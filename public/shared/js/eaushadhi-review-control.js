import { supabase } from "./supabaseClient.js";
import { Platform } from "./platform.js";
import { mountModuleActionIcons } from "./sasv-module-chrome.js";
import { showToast } from "./toast.js";
import { createProgrammeUi } from "./eaushadhi-programme-ui.js";
import {
  PORTAL_ACTIONS,
  portalActionArgs,
  portalActionReady,
  portalBanner,
  portalBannerHtml,
  portalDialogHtml,
  portalStage,
} from "./eaushadhi-portal-status.js";
import { createDocumentApi, describeApprovedCopy, reportStoragePath, validateDocumentFile, TONE_CLASS } from "./eaushadhi-documents.js";
import { createStabilityReportUi, docButton, docInfo } from "./eaushadhi-documents-ui.js";
import { confirmDialog, pill } from "./eaushadhi-programme-dom.js";
import { itemRow } from "./eaushadhi-programme-workspace.js";
import { createSharedCopyActions, confirmUploadText } from "./eaushadhi-shared-copy.js";
import { enhancePharmActions, enhanceProductDetails, refreshQuickButtons, PORTAL_DISEASES_MAX, STANDARD_WORDING, toPortalText, installHoverHints, searchableSelect, suggestInput } from "./eaushadhi-details-enhance.js";
import { openLineReferenceWindow, lineReferenceDetail } from "./eaushadhi-line-reference.js";
import { deriveActions, exactKey, loadActionList, loadDiseaseMap, openDiseaseDialog } from "./eaushadhi-disease-map.js";
import { createDiseaseTab, createProductListTab } from "./eaushadhi-rail-lists.js";
import { createQcRegisterApi, newStudyDraft, payloadFromDraft, sourceKeyFor } from "./eaushadhi-qc-register.js";
import { createQcRegisterUi } from "./eaushadhi-qc-register-ui.js";
import { createQcPortalPanel } from "./eaushadhi-qc-portal-panel.js";
import { enterCompositionLines, explainBlockers, lockedCard, note, noteList, plainCode, portalButton, portalCard, portalRow } from "./eaushadhi-portal-cards.js";
import { stageList } from "./eaushadhi-programme-model.js";
import { approveClassicalReference, classicalCardStates, classicalEntryHtml, classicalErrorText, classicalPortalRows, classicalSelectedId, loadClassicalReference, reopenClassicalReference, saveClassicalReference } from "./eaushadhi-classical.js";
import {
  AUTOSAVE_DEBOUNCE_MS,
  CLASS_LENSES,
  COMPOSITION_ATTENTION_FILTERS,
  COMPOSITION_REVIEW_LENSES,
  EVIDENCE_BUCKET,
  ERROR_KIND,
  QUEUE_RENDER_CHUNK,
  REVIEW_LENSES,
  SYSTEM_LENSES,
  WORKFLOW_STAGES,
  WORKSPACE_TABS,
  actionSetVerifyPendingCopy,
  actionsDirty,
  actionsDraftFromRows,
  applyCombinedRestrictedDeclaration,
  autosaveStateLabel,
  CANONICAL_PROMOTE_NOTES,
  CANONICAL_VERIFY_NOTES,
  FIRST_CONTROLLED_PRODUCT_ID,
  canPromoteFormulation,
  canVerifyProductWorkflow,
  canCorrectWorkingSourceLine,
  canEditReviewedSection,
  canSubmitSourceResolution,
  canSubmitPostEntryIngredientFormReconcile,
  canSubmitWorkingSourceCorrection,
  canVerifyActionSet,
  canVerifyClassification,
  canVerifyCompositionLine,
  canVerifyProductDetails,
  classificationDirty,
  classificationDraftFromReview,
  classificationScopedOptionsUnloaded,
  classificationSuggestionCopy,
  classificationVerifyPendingCopy,
  CLASSIFICATION_OPTIONS_UNLOADED_COPY,
  CLASSIFICATION_SUBTYPE_INDEPENDENCE_NOTE,
  clearIncompatibleClassificationChildren,
  classifyRpcError,
  combinedRestrictedDeclarationState,
  COMBINED_RESTRICTED_DECLARATION_LABEL,
  COMBINED_RESTRICTED_YES_UNAVAILABLE_COPY,
  compositionFiltersAreActive,
  compositionIsComplete,
  DEFAULT_IN_PROGRESS_PORTAL_REASON,
  detailsDraftFromReview,
  detailsDirty,
  eligibleIngredientFormReconcileOptions,
  isPortalDiseasesVerified,
  portalDiseasesCharsetOk,
  portalFieldsDraftFromRow,
  portalFieldsDirty,
  portalFieldsSaveReady,
  portalTextDraftFromRow,
  portalTextEditableValue,
  PORTAL_SHELFMONTH_ROUTE_OPTIONS,
  displayText,
  DOCUMENT_PURPOSE,
  EVIDENCE_CONTRACT_UNAVAILABLE,
  EVIDENCE_EXTENSION_REQUIRED_COPY,
  EVIDENCE_FILENAME_RENAME_COPY,
  EVIDENCE_MIME_EXTENSION_MISMATCH_COPY,
  entryStatusChipClass,
  evidenceFileExtension,
  evidenceFileNameMatchesExpected,
  evidenceFileTypeMatchesExtension,
  filterCompositionLines,
  findQueueRow,
  filterQueueRows,
  flushDebounced,
  formatFileSize,
  formatIssueDetails,
  formatRawQuantityDisplay,
  formatShowingCount,
  formatVerifiedTotal,
  governedCopyUploadReady,
  idsEqual,
  isEditableKeyboardTarget,
  isVerifiedStatus,
  issuesForLine,
  joinHtmlParts,
  lineDirty,
  lineDraftFromRow,
  lineHasResolvableSourceIssue,
  lineSaveForReviewUi,
  LINE_SAVED_FOR_REVIEW_LABEL,
  lineSelectionsComplete,
  lineVerifyPendingCopy,
  lineSourceGaps,
  normalizeReviewNotesForDisplay,
  mergePreservedLineDraft,
  nextQueueRenderCount,
  nextRequiredAction,
  nextRovingIndex,
  normalizeEntryStatus,
  normalizeReviewStatus,
  preEntryReopenAvailability,
  postEntryIngredientFormReconcileAvailability,
  openErrorOrBlockerCount,
  optionId,
  parseOptionalNumericQuantity,
  portalFieldSpecs,
  PORTAL_ENTRY_ON_NO_AUTOSAVE_COPY,
  classificationSelectedOptionDisplay,
  productDetailsVerifyPendingCopy,
  provenanceLabel,
  resetQueueRenderCount,
  resolveClassificationSubtypeMode,
  resolveFieldProvenance,
  reviewStatusChipClass,
  safeText,
  scheduleDebounced,
  selectableClassificationOptions,
  severityLabel,
  severityRank,
  shouldAppendQueueChunk,
  shouldApplyPromoteNotesDefault,
  shouldApplyVerifyNotesDefault,
  sourceFieldDisplay,
  suggestionBasisSummary,
  summarizeVerifyReviewedLines,
  syncWorkingSourceQuantityDraft,
  approvalNoticeFromError,
  bulkApprovalSummary,
  fourEyesMessage,
  REOPEN_CONFIRM_WORD,
  stageApprovalBlock,
  stageSaverCopy,
  userMessageForError,
  validateEvidenceFile,
  workingActionReviewStatus,
  workingSourceChanges,
  workingSourceDraftFromRow,
  SUGGESTION_FIELD_KEYS,
  toInt,
  verifyReviewedConfirmLabel,
  verifyReviewedEmptyGuidance,
  visibleQueueRows,
  workflowStageComplete,
} from "./eaushadhi-review-helpers.js";
import {
  associateReferenceMappingsByLine,
  filterReferenceDictionary,
  positiveReferenceSelectionId,
  referenceGovernanceLabel,
} from "./eaushadhi-reference-mapping.js";
import {
  createReferenceAliasDraft,
  createReferencePortalMappingDraft,
  createReferenceWork,
  EaushadhiRpcError,
  fetchReferenceDictionary,
  fetchReferenceWorkOptions,
  fetchProductQueue,
  fetchWorklist,
  fetchMyRoles,
  fetchActivity,
  fetchStageReviewState,
  fetchDocumentUploadContract,
  fetchProductClassificationOptions,
  fetchProductPortalText,
  addCompositionLine,
  fetchIngredientLookup,
  fetchProductReferenceRecords,
  fetchInventoryUnitCodes,
  createIngredientIdentity,
  linkLineIdentity,
  linkSameNameLines,
  searchIngredientIdentities,
  fetchLineReferenceData,
  removeCompositionLine,
  correctWorkingSourceLine,
  fetchSourceIssueContext,
  verifyReferenceAlias,
  verifyReferenceMapping,
  loadProductWorkspace,
  loadSessionCatalogs,
  registerApprovedProductCopy,
  removeApprovedProductCopyObject,
  reopenLineReview,
  reconcilePostEntryLineIngredientForm,
  reopenProductActions,
  fetchPortalStatus,
  fetchProductChanges,
  recordPortalAction,
  reopenProductClassification,
  reopenProductReview,
  resolveSourceIssue,
  saveLineReview,
  saveProductActions,
  saveProductClassificationReview,
  saveProductReview,
  saveProductDossierPortalFields,
  saveProductPortalText,
  signedApprovedProductCopyUrl,
  evidenceFileSize,
  uploadApprovedProductCopyObject,
} from "./eaushadhi-review-api.js";
import {
  CACHE_NAME_UX1,
  ROLE_FALLBACK,
  WORKLIST_QUEUES,
  WORKLIST_TAB_KEY,
  actionDecision,
  decorateWorkspace,
  filterWorklistRows,
  nextActionDecision,
  normalizeWorklistRow,
  placeTechnicalDrawer,
  setActionState,
  signedInRoleLabel,
  worklistLevelChoices,
  worklistEmptyHtml,
  worklistFiltersActive,
  worklistModalHtml,
  worklistRowHtml,
  worklistTabsHtml,
  workspaceTabForStage,
} from "./eaushadhi-review-worklist.js";
import {
  captureWorkerPortalContract,
  connectWorkerBrowser,
  getWorkerStatus,
  onWorkerStatus,
  openWorkerCaptureFolder,
  recheckWorkerLogin,
  readQcFillPreflight,
  executeQcPrepRun,
  previewWorkerProductDetails,
  previewWorkerComposition,
  recoverWorkerCompositionRun,
  rebasePortalProjectionProductDetails,
  reconcileAmbiguousSaveProductDetails,
  recoverAmbiguousSaveExactOneProductDetails,
  resumeWorkerProductDetails,
  startWorkerProductDetails,
  startWorkerCompositionLine,
  stopWorkerBrowser,
  verifyWorkerCompositionStage,
  workerApiAvailable,
} from "./eaushadhi-review-worker-client.js";

const $ = (id) => document.getElementById(id);

const access = {
  userId: null,
  canView: false,
  canEdit: false,
  loaded: false,
  loadError: false,
};

const state = {
  surface: "queue",
  queue: [],
  queueView: {
    search: "",
    reviewLens: "all",
    systemLens: "all",
    classLens: "all",
    renderedCount: QUEUE_RENDER_CHUNK,
    scrollTop: 0,
    focusedProductId: null,
    openedProductId: null,
  },
  compositionView: {
    search: "",
    reviewLens: "all",
    attention: "all",
    renderedCount: QUEUE_RENDER_CHUNK,
    focusedLineId: null,
    scrollTop: 0,
  },
  compositionModalLineId: null,
  compositionModalReturnFocusId: null,
  compositionModalOrder: [],
  compositionLineHtml: new Map(),
  catalogs: {
    portalOptions: {
      INGREDIENT_TYPE: [],
      INGREDIENT_FORM: [],
      PART_USED: [],
      MEASUREMENT_UNIT: [],
      REFERENCE: [],
    },
    permissionPurposeOptions: [],
    pharmacologicalActionOptions: [],
  },
  selectedProductId: null,
  myRoles: { ...ROLE_FALLBACK },
  stageReview: [],
  stageReviewLoaded: false,
  stageReviewFailed: false,
  approvalNotice: null,
  pendingApproval: null,
  worklist: null,
  worklistRow: null,
  worklistError: false,
  worklistQueue: "TO_VERIFY",
  worklistCategory: "all",
  worklistSubcategory: "all",
  worklistGroup: "all",
  worklistBlocked: false,
  worklistQuery: "",
  worklistRenderedCount: 0,
  worklistScrollTop: 0,
  worklistFocusedId: null,
  tab: "overview",
  queueRow: null,
  review: null,
  lines: [],
  referenceMappings: [],
  referenceDictionary: {
    loaded: false,
    loading: false,
    error: null,
    rows: [],
    search: "",
    statusFilter: "all",
    portalFilter: "",
  },
  referenceWorkOptions: [],
  referenceWorkOptionsLoaded: false,
  actions: [],
  evidence: null,
  issues: [],
  dossierPortalFields: null,
  detailsDraft: null,
  detailsBaseline: null,
  portalFieldsDraft: null,
  portalFieldsBaseline: null,
  portalFieldsSaveStatus: "",
  portalTextRow: null,
  portalTextDraft: null,
  portalTextSaveStatus: "",
  classification: null,
  classificationDraft: null,
  classificationBaseline: null,
  classificationOptions: {
    PRODUCT_TYPE: [],
    PRODUCT_CATEGORY: [],
    PRODUCT_SUBTYPE: [],
  },
  classificationSaveStatus: "",
  lineDrafts: new Map(),
  lineBaselines: new Map(),
  actionsDraft: [],
  actionsBaseline: [],
  unlinkedLineIds: null,
  linkCache: new Map(),
  promoteNotes: "",
  promoteNotesOrigin: "unset",
  verifyNotes: "",
  verifyNotesOrigin: "unset",
  workerStatus: null,
  workerProductDetailsPreview: null,
  workerProductDetailsResult: null,
  workerReconcileResult: null,
  workerRebaseResult: null,
  workerExactOneRecoveryResult: null,
  workerCompositionPreview: null,
  compositionBulk: null,
  workerCompositionResult: null,
  workerCaptureResult: null,
  loadGen: 0,
  busy: false,
  preservedAfterStale: false,
  resolvedSourceByLine: new Map(),
  sourceResolve: {
    open: false,
    lineId: null,
    context: null,
    confirmIdentity: false,
    confirmPartUsed: false,
    notes: "",
    trigger: null,
  },
  sourceCorrect: {
    open: false,
    lineId: null,
    before: null,
    draft: null,
    trigger: null,
  },
  reopen: {
    open: false,
    kind: null,
    lineId: null,
    reason: "",
    trigger: null,
  },
  postEntryReconcile: {
    open: false,
    lineId: null,
    targetIngredientFormOptionId: null,
    reason: "",
    trigger: null,
  },
  verifyReviewed: { open: false, running: false },
  productDetailsConfirm: {
    open: false,
    mode: null,
    trigger: null,
    resolve: null,
  },
  compositionConfirm: { open: false, trigger: null, resolve: null },
  compositionStageVerifyConfirm: { open: false, trigger: null, resolve: null },
  lineSaveStatus: new Map(),
  detailsSaveStatus: "",
  actionsSaveStatus: "",
  actionsReviewStatus: "PENDING",
  copy: null,
  copyPick: null,
  copyContract: null,
  copyContractError: "",
  // canonical document lifecycle (EA-CANON Stage 2): mode is decided per product by the server's own document state
  docMode: "probing",
  docState: null,
  docLoadedFor: null,
  docLoading: false,
  docRequest: 0,
  docNotice: "",
};

let searchTimer = null;
let compositionSearchTimer = null;
const autosaveTimers = new Map();
const lineInflight = new Set();
const lineQueued = new Set();
const lineHalted = new Set();
let detailsInflight = false;
let detailsQueued = false;
let detailsHalted = false;
let portalFieldsInflight = false;
let portalFieldsQueued = false;
let portalFieldsHalted = false;
let classificationInflight = false;
let classificationQueued = false;
let classificationHalted = false;
let actionsInflight = false;
let actionsQueued = false;
let actionsHalted = false;

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function canWrite() {
  return access.canEdit === true;
}

let programme = null;

function setAppMode(mode) {
  const surfaces = {
    programme: "programmePanel",
    queue: "queuePanel",
    product: "workspacePanel",
    "reference-dictionary": "referenceDictionaryPanel",
    "disease-map": "diseaseMapPanel",
    "product-list": "productListPanel",
  };
  if (!Object.hasOwn(surfaces, mode)) throw new Error(`Unknown application surface: ${mode}`);
  state.surface = mode;
  if (mode !== "reference-dictionary") closeReferenceDictionaryFilterMenu();
  document.body.classList.toggle("ea-mode-programme", mode === "programme");
  document.body.classList.toggle("ea-mode-queue", mode === "queue");
  document.body.classList.toggle("ea-mode-product", mode === "product");
  document.body.classList.toggle("ea-mode-reference-dictionary", mode === "reference-dictionary");
  Object.entries(surfaces).forEach(([surface, panelId]) => {
    const panel = $(panelId);
    if (!panel) return;
    const active = surface === mode;
    panel.hidden = !active;
    panel.inert = !active;
    if (active) panel.removeAttribute("aria-hidden");
    else panel.setAttribute("aria-hidden", "true");
  });
  programme?.renderNav();
}

function isProductMode() {
  return document.body.classList.contains("ea-mode-product");
}

function setStatus(message, type = "info") {
  const el = $("statusArea");
  if (!el) return;
  if (!message) {
    el.hidden = true;
    el.textContent = "";
    el.removeAttribute("data-type");
    return;
  }
  el.hidden = false;
  el.textContent = message;
  el.dataset.type = type;
}

function setAccessDenied(message) {
  const status = $("accessStatus");
  const panel = $("mainPanel");
  if (status) {
    status.hidden = false;
    status.textContent = message;
  }
  if (panel) panel.hidden = true;
}

function applyPermissionUi() {
  const banner = $("viewOnlyBanner");
  if (banner) banner.hidden = !(access.canView && !access.canEdit);
  document.body.classList.toggle("view-only-mode", access.canView && !access.canEdit);
  document.querySelectorAll("[data-edit-action='true']").forEach((el) => {
    if (
      !(
        el instanceof HTMLButtonElement ||
        el instanceof HTMLInputElement ||
        el instanceof HTMLSelectElement ||
        el instanceof HTMLTextAreaElement
      )
    ) {
      return;
    }
    el.disabled = !canWrite() || state.busy || el.dataset.forceDisabled === "true";
  });
}

function setHintEl(id, text) {
  const el = $(id);
  if (!el) return;
  const value = safeText(text);
  el.hidden = !value;
  el.textContent = value;
}

function syncPortalFieldsUi() {
  // Portal dossier fields have no verify action; autosave status only.
  if (state.portalFieldsSaveStatus === "saved") $("portalFieldsPending")?.remove();
}

function portalFieldsEditable() {
  return canWrite() && normalizeEntryStatus(editingEntryStatus()) === "NOT_STARTED"
    && !isVerifiedStatus(state.review?.review_status);
}

function currentPreEntryReopenAvailability(kind, lineId = null) {
  let reviewStatus = null;
  if (kind === "line") {
    reviewStatus = state.lines.find((row) =>
      idsEqual(row?.source_composition_line_id, lineId),
    )?.review_status;
  } else if (kind === "details") {
    reviewStatus = state.review?.review_status;
  } else if (kind === "classification") {
    reviewStatus = state.classification?.review_status;
  } else if (kind === "actions") {
    reviewStatus = state.actionsReviewStatus;
  }
  // an approved entry of a verified product may be reopened too: the server then marks the product "Portal needs update"
  const entryStatus = ["verified", "update"].includes(currentPortalStage()) ? "NOT_STARTED" : state.queueRow?.entry_status;
  return preEntryReopenAvailability({
    reviewStatus,
    canEdit: canWrite(),
    entryStatus,
  });
}

function preEntryReopenButton({ kind, lineId = null, id, label, dataAttribute = "", withIcon = false }) {
  const availability = currentPreEntryReopenAvailability(kind, lineId);
  if (!availability.visible) return "";
  const disabled = availability.enabled
    ? ""
    : ` disabled aria-disabled="true" data-force-disabled="true" title="${escapeHtml(availability.reason)}"`;
  const content = withIcon
    ? `<svg class="ea-icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3.2 7.2A5 5 0 1 1 4 11"/><path d="M3 3.6v3.8h3.8"/></svg><span class="ea-btn-label">${escapeHtml(label)}</span>`
    : escapeHtml(label);
  const extra = withIcon ? ` ea-line-btn` : "";
  return `<button type="button" class="icon-btn with-label ea-reopen-btn ea-btn ea-btn--secondary${extra}" id="${escapeHtml(id)}" aria-label="${escapeHtml(label)}" data-edit-action="true"${dataAttribute}${disabled}>${content}</button>`;
}

function currentPostEntryIngredientFormReconcile(lineId) {
  const id = String(lineId || "");
  const line = state.lines.find((row) => idsEqual(row?.source_composition_line_id, id));
  const draft = state.lineDrafts.get(id) || (line ? lineDraftFromRow(line) : null);
  const queueRow = state.queueRow;
  const availability = postEntryIngredientFormReconcileAvailability({
    productId: state.selectedProductId,
    reviewStatus: line?.review_status,
    canEdit: canWrite(),
    entryStatus: queueRow?.entry_status,
    lineRowVersion: draft?.rowVersion,
    workflowRowVersion: queueRow?.workflow_row_version,
  });
  return {
    line,
    draft,
    availability,
    options: eligibleIngredientFormReconcileOptions(
      state.catalogs.portalOptions.INGREDIENT_FORM,
    ),
  };
}

function postEntryIngredientFormReconcileButton(lineId) {
  const authority = currentPostEntryIngredientFormReconcile(lineId);
  if (!authority.availability.visible) return "";
  return `<button type="button" class="icon-btn with-label ea-btn ea-btn--secondary" data-edit-action="true" id="btn-reconcile-${escapeHtml(lineId)}" data-line-reconcile="${escapeHtml(lineId)}">Reconcile mapping</button>`;
}

const CANONICAL_DISEASES_LOCK_STATUSES = Object.freeze([
  "IN_PROGRESS",
  "ENTERED",
  "PORTAL_VERIFIED",
  "SUBMITTED",
]);

function canonicalDiseasesLocked() {
  return CANONICAL_DISEASES_LOCK_STATUSES.includes(
    normalizeEntryStatus(editingEntryStatus()),
  );
}

function portalTextReasonRequired() {
  return normalizeEntryStatus(state.queueRow?.entry_status) === "IN_PROGRESS";
}

function newPortalTextDraft(row) {
  const fresh = portalTextDraftFromRow(row);
  return {
    ...fresh,
    editableText: portalTextEditableValue(fresh) || toPortalText(fresh.canonicalText).text,
    reason:
      safeText(fresh.portalReviewNotes) ||
      (portalTextReasonRequired() ? DEFAULT_IN_PROGRESS_PORTAL_REASON : ""),
  };
}

function portalTextDirty(draft, row) {
  if (!draft) return false;
  const baseline = newPortalTextDraft(row);
  return (
    safeText(draft.editableText) !== safeText(baseline.editableText) ||
    safeText(draft.reason) !== safeText(baseline.reason)
  );
}

function portalTextEntryLocked() {
  return ["ENTERED", "PORTAL_VERIFIED", "SUBMITTED"].includes(
    normalizeEntryStatus(editingEntryStatus()),
  );
}

function portalTextApproved() {
  return isVerifiedStatus(state.portalTextRow?.portal_review_status);
}

/** The server refuses a change once both the text and Product Details are approved; reopening Product Details opens it. */
function portalTextApprovalLocked() {
  return portalTextApproved() && isVerifiedStatus(state.review?.review_status)
    && normalizeEntryStatus(state.queueRow?.entry_status) !== "IN_PROGRESS";
}

/** One status for the Product description card: its text approval first, then the Product Details approval. */
function productDescriptionStatus() {
  const portal = state.portalTextRow?.portal_review_status || "PENDING";
  if (!isVerifiedStatus(portal)) return portal === "REVIEW_REQUIRED" ? "IN_REVIEW" : portal;
  return state.review?.review_status || "PENDING";
}

function portalTextBlockingReason() {
  if (portalTextEntryLocked() && currentPortalStage() === "update") return "Locked: reopen Product description to change the portal text.";
  if (portalTextEntryLocked()) {
    return "Locked: portal entry for this product is already done, so the portal text cannot be changed.";
  }
  const draft = state.portalTextDraft;
  if (!draft) return "Portal text is unavailable for this product.";
  if (draft.rowVersion == null) {
    return "Portal text row version is unavailable. Refresh the product before saving.";
  }
  const text = safeText(draft.editableText);
  if (!text) return "Portal text is required.";
  if (text.length > PORTAL_DISEASES_MAX) {
    return `Portal text is ${text.length} characters; the portal accepts ${PORTAL_DISEASES_MAX}.`;
  }
  if (!portalDiseasesCharsetOk(text)) {
    return "Portal text contains characters the portal rejects. Allowed: A-Z a-z 0-9 space , ; : / @ . ' -";
  }
  if (portalTextReasonRequired() && !safeText(draft.reason)) {
    return "A reason is required while portal entry is IN_PROGRESS.";
  }
  return "";
}

/** Why this person cannot approve the portal text now; empty when they can. */
function portalTextApprovalReason() {
  const blocked = portalTextBlockingReason();
  if (blocked) return blocked;
  const draft = state.portalTextDraft;
  if (draft && isVerifiedStatus(state.portalTextRow?.portal_review_status)
    && safeText(draft.editableText) === safeText(state.portalTextRow?.selected_portal_text)) {
    return "This portal text is already approved.";
  }
  const gate = stageGate("details");
  const row = state.portalTextRow;
  const wording = safeText(draft?.editableText);
  // whoever types their own wording cannot approve it; the system's wording follows the Product Details saver
  if (draft && row && wording !== safeText(row.suggested_portal_text)) {
    if (wording !== safeText(row?.selected_portal_text)) {
      return "This wording is not saved yet. Once saved, another person approves it.";
    }
    if (row?.wording_typed) {
      if (row.wording_typed_by_me) return "You typed this wording. Another person must approve it.";
      return gate?.code === "APPROVER_ROLE_REQUIRED" ? gate.userMessage : "";
    }
  }
  return gate?.userMessage || "";
}

function syncPortalTextUi() {
  const locked = portalTextEntryLocked() || portalTextApprovalLocked();
  ["fldPortalDiseases", "fldPortalDiseasesReason"].forEach((id) => {
    const field = $(id);
    if (!field) return;
    field.readOnly = locked || field.dataset.auto === "true"; // the portal text is never typed
    field.setAttribute("aria-readonly", String(field.readOnly));
  });
  // approved and unchanged: nothing to press and nothing to explain
  const settled = portalTextApproved()
    && safeText(state.portalTextDraft?.editableText) === safeText(state.portalTextRow?.selected_portal_text);
  $("btnVerifyPortalDiseases")?.closest?.(".action-row")?.classList.toggle("ea-hidden", settled);
  const hint = settled ? "" : portalTextApprovalReason();
  const ok = !settled && !hint && canWrite();
  ["btnVerifyPortalDiseases"].forEach((id) => {
    const btn = $(id);
    if (!btn) return;
    btn.disabled = !ok || state.busy;
    btn.dataset.forceDisabled = ok ? "false" : "true";
    if (hint) btn.title = hint;
    else btn.removeAttribute("title");
  });
  setHintEl("portalDiseasesHint", hint);
}

function stageRow(stage, itemKey = null) {
  const key = itemKey == null || itemKey === "" ? "" : String(itemKey);
  return (state.stageReview || []).find((row) => row?.stage === stage && String(row.item_key || "") === key) || null;
}

function stageGate(stage, itemKey = null) {
  if (state.stageReviewFailed === true || state.stageReviewLoaded !== true) return null;
  return stageApprovalBlock(stageRow(stage, itemKey), { failed: false, loaded: true });
}

function combineApproval(fieldOk, fieldReason, stage, itemKey = null) {
  if (fieldOk !== true) return { ok: false, reason: fieldReason || "", code: "" };
  const gate = stageGate(stage, itemKey);
  if (gate) return { ok: false, reason: gate.userMessage, code: gate.code };
  return { ok: true, reason: "", code: "" };
}

function stageSaverHtml(stage, itemKey = null) {
  const id = itemKey == null || itemKey === "" ? `stageSaver-${stage}` : `stageSaver-${stage}-${itemKey}`;
  const text = state.stageReviewLoaded === true && state.stageReviewFailed !== true
    ? stageSaverCopy(stageRow(stage, itemKey), qcIstStamp)
    : "";
  return `<p class="muted-note" id="${escapeHtml(id)}"${text ? "" : " hidden"}>${escapeHtml(text)}</p>`;
}

function approvalNoticeHtml(stage, itemKey = "") {
  const notice = state.approvalNotice;
  if (!notice || notice.stage !== stage || String(notice.itemKey || "") !== String(itemKey || "")) return "";
  if (!notice.unknown) return "";
  return `<div class="ea-approval-notice"><p class="disabled-reason">${escapeHtml(`${notice.text} ${notice.next}`)}</p></div>`;
}

function rememberApprovalRefusal(err) {
  const pending = state.pendingApproval;
  if (!pending) return;
  const notice = approvalNoticeFromError(err);
  state.approvalNotice = {
    stage: pending.stage,
    itemKey: pending.itemKey || "",
    ...notice,
    technical: state.myRoles?.is_approver === true ? {
      code: notice.code || safeText(err?.original?.code || err?.code),
      rpc: safeText(err?.rpcName),
      hint: safeText(err?.original?.hint || err?.hint),
    } : null,
  };
}

async function loadStageReview(productId) {
  try {
    const rows = await fetchStageReviewState(productId);
    return { rows: Array.isArray(rows) ? rows : [], failed: false };
  } catch (err) {
    console.error("[eaushadhi] stage review state failed", err);
    return { rows: [], failed: true };
  }
}

function applyStageReviewResult(result) {
  state.stageReview = result?.rows || [];
  state.stageReviewFailed = result?.failed === true;
  state.stageReviewLoaded = result?.failed !== true;
}

function paintStageSaver(stage, itemKey = null) {
  const id = itemKey == null || itemKey === "" ? `stageSaver-${stage}` : `stageSaver-${stage}-${itemKey}`;
  const el = document.getElementById(id);
  if (!el) return;
  const text = state.stageReviewLoaded === true && state.stageReviewFailed !== true
    ? stageSaverCopy(stageRow(stage, itemKey), qcIstStamp)
    : "";
  el.hidden = !text;
  el.textContent = text;
  if (stage === "line") syncCompositionLineFooterMessage();
}

function applyStageReviewChrome() {
  paintStageSaver("details");
  paintStageSaver("classification");
  paintStageSaver("actions");
  for (const row of state.lines || []) {
    const lineId = row?.source_composition_line_id;
    paintStageSaver("line", lineId);
    syncLineVerifyUi(lineId);
  }
  syncDetailsVerifyUi();
  syncClassificationVerifyUi();
  syncActionsVerifyUi();
  if (isProductMode()) applyWorkspaceChrome();
}

async function refreshStageReview({ render = false } = {}) {
  const productId = state.selectedProductId;
  if (!productId) return;
  const result = await loadStageReview(productId);
  if (!idsEqual(state.selectedProductId, productId)) return;
  applyStageReviewResult(result);
  if (render && isProductMode()) renderActiveTab();
  else applyStageReviewChrome();
}

function applyApprovalButton(btn, decision, hintId) {
  if (!btn) return;
  const blocked = decision.ok !== true;
  btn.disabled = blocked || !canWrite() || state.busy;
  btn.dataset.forceDisabled = blocked ? "true" : "false";
  if (decision.code) btn.dataset.blockCode = decision.code;
  else delete btn.dataset.blockCode;
  if (decision.reason) btn.title = decision.reason;
  else btn.removeAttribute("title");
  setHintEl(hintId, decision.reason);
}

function syncDetailsVerifyUi() {
  const btn = $("btnVerifyDetails");
  if (!btn) return;
  const fieldOk = canVerifyProductDetails(state.detailsDraft, {
    canEdit: canWrite(),
    saveStatus: state.detailsSaveStatus,
  });
  const fieldReason = productDetailsVerifyPendingCopy(state.detailsDraft, {
    saveStatus: state.detailsSaveStatus,
  });
  applyApprovalButton(btn, combineApproval(fieldOk, fieldReason, "details"), "detailsVerifyHint");
}

/** The diseases decide the actions, so nobody types them: they still have to be saved for review before another person approves. */
function actionsNeedSave() {
  if (isVerifiedStatus(state.actionsReviewStatus) || !actionsShown().length) return false;
  if (!sameActions(actionsShown(), state.actionsDraft)) return true;
  return state.stageReviewLoaded === true && state.stageReviewFailed !== true && !stageRow("actions")?.saved_at;
}

function syncActionsVerifyUi() {
  const btn = $("btnVerifyActions");
  if (!btn) return;
  const needsSave = actionsNeedSave();
  btn.textContent = needsSave ? "Save for review" : "Approve";
  btn.dataset.mode = needsSave ? "save" : "approve";
  if (needsSave) {
    const stale = state.actionsSaveStatus === "stale";
    applyApprovalButton(btn, { ok: !stale, reason: stale ? "Server data changed - refresh/review required" : "", code: "" }, "actionsVerifyHint");
    setHintEl("actionsVerifyHint", "Save for review first. A different approver then approves it.");
    return;
  }
  const fieldOk = canVerifyActionSet({
    actions: actionsShown(),
    reviewStatus: state.actionsReviewStatus,
    saveStatus: state.actionsSaveStatus,
    canEdit: canWrite(),
  });
  const fieldReason = actionSetVerifyPendingCopy({
    actions: actionsShown(),
    reviewStatus: state.actionsReviewStatus,
    saveStatus: state.actionsSaveStatus,
  });
  applyApprovalButton(btn, combineApproval(fieldOk, fieldReason, "actions"), "actionsVerifyHint");
}

function syncClassificationVerifyUi() {
  const btn = $("btnVerifyClassification");
  if (!btn) return;
  const fieldOk = canVerifyClassification(state.classificationDraft, {
    canEdit: canWrite(),
    saveStatus: state.classificationSaveStatus,
    reviewStatus: state.classification?.review_status,
    categoryOptions: state.classificationOptions.PRODUCT_CATEGORY,
    subtypeOptions: state.classificationOptions.PRODUCT_SUBTYPE,
  });
  const fieldReason = classificationVerifyPendingCopy(state.classificationDraft, {
    saveStatus: state.classificationSaveStatus,
    reviewStatus: state.classification?.review_status,
    categoryOptions: state.classificationOptions.PRODUCT_CATEGORY,
    subtypeOptions: state.classificationOptions.PRODUCT_SUBTYPE,
  });
  applyApprovalButton(btn, combineApproval(fieldOk, fieldReason, "classification"), "classificationVerifyHint");
}

function syncLineSaveReviewUi(lineId) {
  const id = String(lineId);
  const btn = document.querySelector(`[data-line-save="${id}"]`);
  if (!btn) return;
  const row = state.lines.find((item) => idsEqual(item.source_composition_line_id, id));
  const ui = lineSaveForReviewUi({
    reviewStatus: row?.review_status,
    draft: state.lineDrafts.get(id),
    baseline: state.lineBaselines.get(id),
    stageRow: stageRow("line", id),
    canWrite: canWrite(),
    busy: state.busy,
  });
  if (!ui.visible || ui.label === LINE_SAVED_FOR_REVIEW_LABEL) {
    btn.hidden = true;
    btn.disabled = true;
    btn.dataset.forceDisabled = "true";
    return;
  }
  btn.hidden = false;
  (btn.querySelector(".ea-btn-label") || btn).textContent = ui.label;
  btn.setAttribute("aria-label", ui.label);
  btn.disabled = !ui.enabled;
  btn.dataset.forceDisabled = ui.enabled ? "false" : "true";
  if (ui.title) btn.title = ui.title;
  else btn.removeAttribute("title");
}

function syncLineVerifyUi(lineId) {
  const id = String(lineId);
  syncLineSaveReviewUi(id);
  const btn = document.querySelector(`[data-line-verify="${id}"]`);
  if (!btn) return;
  const row = state.lines.find((item) => idsEqual(item.source_composition_line_id, id));
  const draft = state.lineDrafts.get(id);
  const saveStatus = state.lineSaveStatus.get(id) || "";
  const fieldOk = canVerifyCompositionLine({
    row,
    draft,
    issues: state.issues,
    lineId: id,
    reviewStatus: row?.review_status,
    saveStatus,
    canEdit: canWrite(),
  });
  const fieldReason = lineVerifyPendingCopy({
    row,
    draft,
    issues: state.issues,
    lineId: id,
    reviewStatus: row?.review_status,
    saveStatus,
  });
  const decision = combineApproval(fieldOk, fieldReason, "line", id);
  btn.disabled = decision.ok !== true || !canWrite() || state.busy;
  btn.dataset.forceDisabled = decision.ok ? "false" : "true";
  if (decision.code) btn.dataset.blockCode = decision.code;
  else delete btn.dataset.blockCode;
  if (decision.reason) btn.title = decision.reason;
  else btn.removeAttribute("title");
  const message = document.querySelector("#compositionLineModalMessage .line-decision-message")
    || btn.closest(".line-card")?.querySelector(".line-decision-message");
  if (message) {
    message.hidden = !decision.reason;
    message.textContent = decision.reason || "";
    message.title = decision.reason || "";
  }
  syncCompositionLineFooterMessage();
}

function syncCompositionLineFooterMessage() {
  const host = $("compositionLineModalMessage");
  if (!host) return;
  const text = Array.from(host.children)
    .filter((node) => !node.hidden)
    .map((node) => safeText(node.textContent))
    .filter(Boolean)
    .join(" · ");
  host.hidden = !text;
  if (text) {
    host.title = text;
    host.setAttribute("aria-label", text);
  } else {
    host.removeAttribute("title");
    host.removeAttribute("aria-label");
  }
}

function toastError(err) {
  showToast(userMessageForError(err) || "Something went wrong.", "error", 5200);
}

function workspaceIsDirty() {
  if (!state.selectedProductId) return false;
  if (qcRegisterUi.hasUnsaved()) return true;
  if (detailsDirty(state.detailsDraft, state.detailsBaseline)) return true;
  if (portalFieldsDirty(state.portalFieldsDraft, state.portalFieldsBaseline)) return true;
  if (classificationDirty(state.classificationDraft, state.classificationBaseline)) return true;
  if (actionsDirty(state.actionsDraft, state.actionsBaseline)) return true;
  for (const [id, draft] of state.lineDrafts.entries()) {
    if (lineDirty(draft, state.lineBaselines.get(id))) return true;
  }
  if (autosaveTimers.size) return true;
  return false;
}

/** Where this product stands on the portal: the server's status when read, otherwise the worklist row. */
function currentPortalStage() {
  const known = state.portalStatus && idsEqual(state.portalStatus.product_id, state.selectedProductId) ? state.portalStatus : null;
  return portalStage(state.queueRow?.entry_status, known);
}

/**
 * On a product reopened for a portal update only the record that was reopened is editable. The Product Details text and portal
 * fields follow the Product Details approval: locked until that approval itself is reopened.
 */
function editingEntryStatus() {
  return currentPortalStage() === "update" && !isVerifiedStatus(state.review?.review_status) ? "NOT_STARTED" : state.queueRow?.entry_status;
}

/** Reopened as a whole product: true until Finish changes. */
function productReopened() {
  return Boolean(state.portalStatus && idsEqual(state.portalStatus.product_id, state.selectedProductId) && state.portalStatus.reopen?.open);
}

function productApproved() {
  return String(state.queueRow?.review_status ?? state.worklistRow?.review_status ?? "").toUpperCase() === "VERIFIED";
}

/** A fully approved product changes only through "Reopen product": the per-entry reopen buttons are then removed. */
function productLocked() {
  const stage = currentPortalStage();
  return stage === "submitted" || (!productReopened() && productApproved() && ["open", "verified", "update"].includes(stage));
}

/** "" while open (or reopened), "verified" when an approved entry may be reopened, "started"/"entered" when locked. */
function portalLockLevel() {
  const stage = currentPortalStage();
  if (stage === "open" || stage === "update") return "";
  if (stage === "verified") return "verified";
  return stage === "started" ? "started" : "entered";
}

async function loadPortalStatus(productId) {
  try {
    const [status, reopen] = await Promise.all([fetchPortalStatus(productId), fetchProductChanges(productId).catch(() => null)]);
    state.portalStatus = { ...status, reopen };
  } catch {
    state.portalStatus = null; // the worklist row still locks the screen; only the portal actions are missing
  }
}

/** Says once where the product stands and offers that stage's actions; the stylesheet removes what cannot work then. */
function syncProductLock() {
  const portal = portalLockLevel();
  const stage = currentPortalStage();
  const approved = state.lines.length > 0 && state.lines.every((row) => isVerifiedStatus(row?.review_status));
  document.body.dataset.eaPortalLock = portal;
  document.body.dataset.eaCompositionLock = portal || approved ? "locked" : "";
  const banner = $("eapLockBanner");
  if (!banner) return;
  const reopened = productReopened();
  const whole = productApproved();
  document.body.dataset.eaProductLock = productLocked() ? "locked" : "";
  // files follow the product: open while it is being collected or reopened as a whole
  document.body.dataset.eaFilesLock = reopened || (stage === "open" && !whole) ? "" : "locked";
  let model = state.selectedProductId
    ? portalBanner(stage, { status: state.portalStatus, approved: whole, reopened, tab: state.tab })
    : null;
  if (!model && approved && state.tab === "composition" && !classicalEntry()) model = { chip: "Approved", tone: "neutral", actions: [], text: "Composition approved. To change it, open a line and reopen it." };
  banner.innerHTML = portalBannerHtml(model, { canWrite: canWrite(), reopenBlock: state.portalStatus?.reopen_block });
  banner.hidden = !model;
}

function lockNoteHtml() {
  return `<span class="ea-lock-note"><svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" focusable="false"><rect x="4" y="7" width="8" height="7" rx="1" fill="none" stroke="currentColor" stroke-width="1.4"></rect><path d="M6 7V5a2 2 0 0 1 4 0v2" fill="none" stroke="currentColor" stroke-width="1.4"></path></svg> ${["started", "entered"].includes(portalLockLevel()) ? "Locked" : productLocked() ? "Approved" : "Approved - reopen to edit"}</span>`;
}

function autosaveForReview(id) {
  if (id === "detailsAutosave") return normalizeReviewStatus(state.review?.review_status) === "IN_REVIEW";
  if (id === "classificationAutosave") return normalizeReviewStatus(state.classification?.review_status) === "IN_REVIEW";
  if (id === "actionsAutosave") return normalizeReviewStatus(state.actionsReviewStatus) === "IN_REVIEW";
  if (String(id).startsWith("line-save-")) {
    const lineId = String(id).slice("line-save-".length);
    const row = state.lines.find((item) => idsEqual(item.source_composition_line_id, lineId));
    return normalizeReviewStatus(row?.review_status) === "IN_REVIEW";
  }
  return false;
}

function autosaveHtml(status, id) {
  const lineId = String(id || "").startsWith("line-save-") ? String(id).slice("line-save-".length) : null;
  const displayStatus = lineId && !status && lineDirty(state.lineDrafts.get(lineId), state.lineBaselines.get(lineId))
    ? "unsaved"
    : status;
  const label = displayStatus === "unsaved"
    ? "Unsaved changes"
    : autosaveStateLabel(displayStatus, { forReview: autosaveForReview(id) });
  if (!label) return `<span class="ea-autosave" ${id ? `id="${escapeHtml(id)}"` : ""} hidden></span>`;
  const tone = displayStatus === "failed" || displayStatus === "stale"
    ? "is-failed"
    : displayStatus === "saved"
      ? "is-saved"
      : displayStatus === "saving"
        ? "is-saving"
        : displayStatus === "unsaved"
          ? "is-unsaved"
          : "";
  const icon = displayStatus === "saved" ? "✓" : displayStatus === "saving" ? "◷" : displayStatus === "failed" || displayStatus === "stale" ? "!" : displayStatus === "unsaved" ? "•" : "";
  const live = lineId ? ' role="status" aria-live="polite"' : displayStatus === "failed" || displayStatus === "stale" ? ' aria-live="polite"' : "";
  return `<span class="ea-autosave${tone ? ` ${tone}` : ""}" ${id ? `id="${escapeHtml(id)}"` : ""}${live}>${icon ? `<span aria-hidden="true">${icon}</span> ` : ""}${escapeHtml(label)}</span>`;
}

function patchAutosaveEl(id, status) {
  const el = $(id);
  if (!el) return;
  const label = status === "unsaved" ? "Unsaved changes" : autosaveStateLabel(status, { forReview: autosaveForReview(id) });
  const icon = status === "saved" ? "✓" : status === "saving" ? "◷" : status === "failed" || status === "stale" ? "!" : status === "unsaved" ? "•" : "";
  el.hidden = !label;
  el.innerHTML = icon ? `<span aria-hidden="true">${icon}</span> ${escapeHtml(label)}` : escapeHtml(label);
  el.classList.toggle("is-failed", status === "failed" || status === "stale");
  el.classList.toggle("is-saving", status === "saving");
  el.classList.toggle("is-saved", status === "saved");
  el.classList.toggle("is-unsaved", status === "unsaved");
  if (String(id).startsWith("line-save-")) {
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
  } else if (status === "failed" || status === "stale") el.setAttribute("aria-live", "polite");
  else el.removeAttribute("aria-live");
  if (status === "saved" && /^(details|classification|actions|portalFields|portalText)Autosave$/.test(String(id))) {
    if (!state.busy && !document.querySelector(".sasv-toast")) showToast("Saved.", "success", 1800);
    paintStageChip(id);
    paintQuickButtons();
  }
  if (id === "detailsAutosave") syncDetailsVerifyUi();
  if (id === "portalFieldsAutosave") syncPortalFieldsUi();
  if (id === "portalTextAutosave") syncPortalTextUi();
  if (id === "actionsAutosave") syncActionsVerifyUi();
  if (id === "classificationAutosave") syncClassificationVerifyUi();
  if (String(id).startsWith("line-save-")) syncLineVerifyUi(String(id).slice("line-save-".length));
}

async function confirmLeaveDirty(returnFocus = "backToQueueBtn") {
  if (!workspaceIsDirty()) return true;
  return openQcConfirm({
    title: "Unsaved review edits",
    message: "You have unsaved review edits. Discard them?",
    okLabel: "Leave without saving",
    cancelLabel: "Stay",
    returnFocus,
    idPrefix: "leaveDirtyConfirm",
  });
}

function chip(statusClass, label) {
  return `<span class="status-chip ${escapeHtml(statusClass)}">${escapeHtml(label)}</span>`;
}

function provenanceChipHtml(lineId, draftKey, provenance) {
  const code = provenance || "no_suggestion";
  return `<span class="prov-chip" data-provenance="${escapeHtml(code)}" data-prov-for="${escapeHtml(lineId)}-${escapeHtml(draftKey)}"><span aria-hidden="true">✦</span> ${escapeHtml(provenanceLabel(code))}</span>`;
}

function filteredQueue() {
  return filterQueueRows(state.queue, {
    search: state.queueView.search,
    reviewLens: state.queueView.reviewLens,
    systemLens: state.queueView.systemLens,
    classLens: state.queueView.classLens,
  });
}

function saveQueueScroll() {
  const wrap = $("queueTableWrap");
  if (wrap) state.queueView.scrollTop = wrap.scrollTop;
}

function restoreQueueScroll() {
  const wrap = $("queueTableWrap");
  if (!wrap) return;
  wrap.scrollTop = state.queueView.scrollTop;
}

function resetQueueChunkAndScroll() {
  const filtered = filteredQueue();
  state.queueView.renderedCount = resetQueueRenderCount(filtered.length);
  state.queueView.scrollTop = 0;
  const wrap = $("queueTableWrap");
  if (wrap) wrap.scrollTop = 0;
}

function syncSearchClear() {
  const clear = $("queueSearchClear");
  if (clear) clear.hidden = !safeText(state.queueView.search);
}

function renderLensGroup(hostId, items, current, attr, { role = "radio" } = {}) {
  const host = $(hostId);
  if (!host) return;
  const className = hostId === "reviewLenses" ? "review-lens" : "lens-pill";
  host.innerHTML = items
    .map((item) => {
      const selected = current === item.id;
      const selectedAttrs =
        role === "tab"
          ? `role="tab" aria-selected="${selected ? "true" : "false"}"`
          : `role="radio" aria-checked="${selected ? "true" : "false"}"`;
      return `<button type="button" class="${className}" data-${attr}="${escapeHtml(item.id)}" ${selectedAttrs} tabindex="${selected ? "0" : "-1"}">${escapeHtml(item.label)}</button>`;
    })
    .join("");
}

function renderLenses() {
  renderLensGroup("reviewLenses", REVIEW_LENSES, state.queueView.reviewLens, "review-lens", {
    role: "tab",
  });
  renderLensGroup("systemLenses", SYSTEM_LENSES, state.queueView.systemLens, "system-lens");
  renderLensGroup("classLenses", CLASS_LENSES, state.queueView.classLens, "class-lens");
}

function renderCompositionFilterLenses() {
  renderLensGroup(
    "compositionReviewLenses",
    COMPOSITION_REVIEW_LENSES,
    state.compositionView.reviewLens,
    "comp-review-lens",
  );
  renderLensGroup(
    "compositionAttentionLenses",
    COMPOSITION_ATTENTION_FILTERS,
    state.compositionView.attention,
    "comp-attention-lens",
  );
  const clear = $("compositionSearchClear");
  if (clear) clear.hidden = !safeText(state.compositionView.search);
  const search = $("compositionSearch");
  if (search && search.value !== state.compositionView.search) {
    search.value = state.compositionView.search;
  }
  syncCompositionFilterControls();
}

function compositionActiveDrawerFilterCount() {
  return Number(state.compositionView.reviewLens !== "all") + Number(state.compositionView.attention !== "all");
}

function syncCompositionFilterControls() {
  const count = compositionActiveDrawerFilterCount();
  const badge = $("compositionFilterBadge");
  if (badge) {
    badge.hidden = count === 0;
    badge.textContent = "";
  }
  const filterBtn = $("compositionFilterBtn");
  if (filterBtn) filterBtn.setAttribute("aria-label", `Filters, ${count} active`);
  const title = $("compositionFilterTitle");
  if (title) title.textContent = `Filters (${count})`;
  const clear = $("btnClearCompositionFiltersDrawer");
  if (clear) clear.disabled = !compositionFiltersAreActive(state.compositionView);
}

function queueRowHtml(row) {
  const ready = row.is_ready_for_entry === true;
  const blockers = toInt(row.open_blockers);
  const portal = toInt(row.open_portal_issues);
  const issues =
    blockers || portal
      ? `B ${blockers} / P ${portal}`
      : "None";
  return `<tr class="queue-row" data-product-id="${escapeHtml(row.product_id)}" tabindex="-1">
    <td class="cell-product">${escapeHtml(displayText(row.product_name))}</td>
    <td><div class="cell-stack"><span class="primary">${escapeHtml(displayText(row.system_label))}</span><span class="secondary">${escapeHtml(displayText(row.medicine_class_label))}</span></div></td>
    <td><div class="cell-stack"><span class="primary">${escapeHtml(displayText(row.dosage_form_label))}</span><span class="secondary">${escapeHtml(displayText(row.subtype_label))}</span></div></td>
    <td>${chip(reviewStatusChipClass(row.review_status), displayText(row.review_status, "PENDING"))}</td>
    <td class="num-cell">${escapeHtml(formatVerifiedTotal(row.verified_lines, row.composition_lines))}</td>
    <td class="num-cell">${escapeHtml(issues)}</td>
    <td>${ready ? chip("success", "READY") : chip("neutral", "Not ready")}</td>
    <td>${chip(entryStatusChipClass(row.entry_status), normalizeEntryStatus(row.entry_status))}</td>
  </tr>`;
}

function visibleQueueRowEls() {
  return Array.from(document.querySelectorAll("#queueTbody tr.queue-row[data-product-id]"));
}

function applyQueueRowRoving() {
  const rows = visibleQueueRowEls();
  if (!rows.length) return;
  const wanted = String(state.queueView.focusedProductId || "");
  const active =
    rows.find((row) => String(row.dataset.productId) === wanted) || rows[0];
  rows.forEach((row) => {
    const on = row === active;
    row.tabIndex = on ? 0 : -1;
    row.classList.toggle("is-focused", on);
  });
  state.queueView.focusedProductId = active.dataset.productId;
  return active;
}

function focusQueueRow(productId, { scroll = true } = {}) {
  if (productId != null) state.queueView.focusedProductId = productId;
  const active = applyQueueRowRoving();
  if (!active) return null;
  active.focus();
  if (scroll) active.scrollIntoView({ block: "nearest" });
  return active;
}

function handleRovingKey(event, host, { wrap = true, autoActivate = true, onActivate } = {}) {
  const key = event.key;
  if (!["ArrowLeft", "ArrowRight", "Home", "End", "Enter", " "].includes(key)) return;
  if (isEditableKeyboardTarget(event.target)) return;
  const items = Array.from(host.querySelectorAll("button"));
  const current = items.indexOf(event.target.closest("button"));
  if (current < 0) return;
  event.preventDefault();
  if (key === "Enter" || key === " ") {
    onActivate?.(items[current]);
    return;
  }
  const next = nextRovingIndex(current, items.length, key, { wrap });
  items[next]?.focus();
  if (autoActivate) onActivate?.(items[next]);
}

function updateShowingCount(shown, total) {
  const count = $("queueRowCount");
  if (count) count.textContent = formatShowingCount(shown, total);
}

function paintQueueBody(rows, emptyMessage) {
  const tbody = $("queueTbody");
  if (!tbody) return;
  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="8"><div class="empty-state">${escapeHtml(emptyMessage)}</div></td></tr>`;
    return;
  }
  tbody.innerHTML = rows.map(queueRowHtml).join("");
}

function renderQueue({ resetChunk = false, restoreScroll = false } = {}) {
  const filtered = filteredQueue();
  if (resetChunk) resetQueueChunkAndScroll();
  if (state.queueView.renderedCount <= 0 && filtered.length) {
    state.queueView.renderedCount = resetQueueRenderCount(filtered.length);
  }
  if (state.queueView.renderedCount > filtered.length) {
    state.queueView.renderedCount = filtered.length;
  }
  const visible = visibleQueueRows(filtered, state.queueView.renderedCount);
  updateShowingCount(visible.length, filtered.length);
  if (!state.queue.length) {
    paintQueueBody([], "No products in the e-Aushadhi review queue.");
  } else if (!filtered.length) {
    paintQueueBody([], "No products match the current search or filter.");
  } else {
    paintQueueBody(visible, "");
  }
  applyQueueRowRoving();
  if (restoreScroll) {
    requestAnimationFrame(() => restoreQueueScroll());
  }
}

function appendQueueChunk({ force = false } = {}) {
  if (isProductMode()) return false;
  const wrap = $("queueTableWrap");
  const tbody = $("queueTbody");
  if (!wrap || !tbody) return false;
  const filtered = filteredQueue();
  if (state.queueView.renderedCount >= filtered.length) return false;
  if (
    !force &&
    !shouldAppendQueueChunk({
      scrollTop: wrap.scrollTop,
      clientHeight: wrap.clientHeight,
      scrollHeight: wrap.scrollHeight,
    })
  ) {
    return false;
  }
  const next = nextQueueRenderCount(state.queueView.renderedCount, filtered.length);
  const extra = filtered.slice(state.queueView.renderedCount, next);
  if (!extra.length) return false;
  const empty = tbody.querySelector(".empty-state");
  if (empty) tbody.innerHTML = "";
  tbody.insertAdjacentHTML("beforeend", extra.map(queueRowHtml).join(""));
  state.queueView.renderedCount = next;
  updateShowingCount(Math.min(next, filtered.length), filtered.length);
  applyQueueRowRoving();
  return true;
}

function optionHtml(options, selectedId, extra = []) {
  const seen = new Set();
  const list = [...extra, ...(Array.isArray(options) ? options : [])];
  const parts = ['<option value="">Select...</option>'];
  for (const opt of list) {
    const id = optionId(opt?.portal_option_id ?? opt?.term_id ?? opt?.id);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const label = safeText(opt?.label);
    if (!label) continue;
    const selected = idsEqual(id, selectedId) ? " selected" : "";
    parts.push(
      `<option value="${escapeHtml(id)}"${selected}>${escapeHtml(label)}</option>`,
    );
  }
  if (selectedId && !seen.has(String(selectedId))) {
    const display = classificationSelectedOptionDisplay(list, selectedId);
    parts.push(
      `<option value="${escapeHtml(selectedId)}" selected>${escapeHtml(
        display.label || "Selected option is not in the current list. Re-open the product or contact the administrator.",
      )}</option>`,
    );
  }
  return parts.join("");
}

function classificationOptionHtml(
  options,
  selectedId,
  { emptyLabel = "Select...", domain = "" } = {},
) {
  const seen = new Set();
  const list = selectableClassificationOptions(options, { domain });
  const parts = [`<option value="">${escapeHtml(emptyLabel)}</option>`];
  for (const opt of list) {
    const id = optionId(opt?.portal_option_id ?? opt?.id);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const label = safeText(opt?.label);
    if (!label) continue;
    const selected = idsEqual(id, selectedId) ? " selected" : "";
    parts.push(
      `<option value="${escapeHtml(id)}"${selected}>${escapeHtml(label)}</option>`,
    );
  }
  if (selectedId && !seen.has(String(selectedId))) {
    const display = classificationSelectedOptionDisplay(options, selectedId, { domain });
    parts.push(
      `<option value="${escapeHtml(selectedId)}" selected>${escapeHtml(display.label)}</option>`,
    );
  }
  return parts.join("");
}

function classificationSubtypeOptionHtml(draft, { optionsUnloaded = false } = {}) {
  const mode = resolveClassificationSubtypeMode({
    ...(draft || {}),
    preserveBlank: false,
  });
  const selected =
    mode === "OPTION" ? optionId(draft?.productSubtypeOptionId) : null;
  // BLANK and UNRESOLVED both render as correctable "Not yet resolved" plus
  // fill-eligible options only (no Blank / "-" choices).
  return classificationOptionHtml(state.classificationOptions.PRODUCT_SUBTYPE, selected, {
    emptyLabel: optionsUnloaded ? CLASSIFICATION_OPTIONS_UNLOADED_COPY : "Not yet resolved",
    domain: "PRODUCT_SUBTYPE",
  });
}

function renderIssues(issues, emptyText) {
  const list = Array.isArray(issues) ? issues : [];
  if (!list.length) {
    return emptyText ? `<div class="muted-note">${escapeHtml(emptyText)}</div>` : "";
  }
  return list
    .slice()
    .sort((a, b) => severityRank(b.severity) - severityRank(a.severity))
    .map((issue) => {
      const sev = severityLabel(issue.severity);
      const details = formatIssueDetails(issue.details_json);
      return `<div class="issue-row">
        <div><span class="sev-text">${escapeHtml(sev)}</span> ${chip(
          sev === "BLOCKER" || sev === "ERROR" ? "danger" : "warning",
          sev,
        )}</div>
        <div>
          <strong>${escapeHtml(displayText(issue.issue_code))}</strong>
          ${details ? `<div class="muted-note">${escapeHtml(details)}</div>` : ""}
        </div>
        <div class="muted-note">${escapeHtml(String(issue.created_at || "").slice(0, 19))}</div>
      </div>`;
    })
    .join("");
}

function stageCtx() {
  return {
    queueRow: state.queueRow || {},
    evidence: state.evidence || {},
    review: state.review || {},
  };
}

function workflowStagesWithQc() {
  const stages = [];
  for (const stage of WORKFLOW_STAGES) {
    // Pharmacological Action is part of the portal's Product Details form, so it is shown inside the Product Details tab (it keeps its own verify and approve).
    if (stage.id === "actions") continue;
    if (stage.id === "evidence") stages.push({ id: "qc", label: "QC Register" });
    stages.push(stage);
  }
  return stages.map((stage, index) => ({ ...stage, step: index + 1 }));
}

function renderWorkflowNav() {
  const host = $("workspaceTabs");
  if (!host) return;
  const ctx = stageCtx();
  host.innerHTML = workflowStagesWithQc().map((stage) => {
    const selected = state.tab === stage.id;
    const complete = stage.id === "qc" ? false : workflowStageComplete(stage.id, ctx) && (stage.id !== "details" || workflowStageComplete("actions", ctx));
    const label = `<span>${escapeHtml(stage.label)}</span>`;
    return `<button type="button" class="workflow-step${complete ? " is-complete" : ""}" role="tab" id="wf-tab-${escapeHtml(stage.id)}" data-tab="${escapeHtml(stage.id)}" aria-controls="tab-${escapeHtml(stage.id)}" aria-selected="${selected ? "true" : "false"}" tabindex="${selected ? "0" : "-1"}">
      <span class="step-no">${escapeHtml(String(stage.step))}</span>
      ${label}
    </button>`;
  }).join("");
}

/** The product's licensed classification path (category > sub-category > group > sub-group), for context beside the portal's own Type / Category / Sub Type fields. */
function licensedClassificationText() {
  const id = Number(state.selectedProductId);
  const wl = Array.isArray(state.worklist) ? state.worklist.find((r) => Number(r?.product_id) === id) : null;
  const q = state.queueRow || {};
  const seen = new Set();
  const parts = [wl?.category_name, wl?.subcategory_name, wl?.group_name || wl?.family, wl?.sub_group_name, wl ? "" : q.system_label, wl ? "" : q.medicine_class_label]
    .map((v) => String(v ?? "").trim())
    .filter((v) => v && !seen.has(v.toLowerCase()) && seen.add(v.toLowerCase()));
  return parts.join(" \u203a ");
}

function renderProductHeader() {
  syncProductLock();
  const row = state.queueRow || {};
  const review = state.review || {};
  const evidence = state.evidence || {};
  $("workspaceTitle").textContent = displayText(
    review.product_name || row.product_name,
    "Product",
  );
  const meta = [
    safeText(row.system_label),
    safeText(row.medicine_class_label),
    [safeText(row.dosage_form_label), safeText(row.subtype_label)].filter(Boolean).join(" / "),
  ]
    .filter(Boolean)
    .join(" / ");
  $("workspaceMeta").textContent = meta;
  const badges = $("workspaceBadges");
  if (badges) {
    badges.innerHTML = [
      chip(
        reviewStatusChipClass(review.review_status || row.review_status),
        displayText(review.review_status || row.review_status, "PENDING"),
      ),
      `<span class="status-chip neutral">Composition ${escapeHtml(
        formatVerifiedTotal(
          row.verified_lines ?? evidence.composition_lines_verified,
          row.composition_lines ?? evidence.composition_lines_total,
        ),
      )}</span>`,
    ].join("");
  }
  programme?.paintWorkspace();
}

function combinedDeclarationControl(draft) {
  const current = combinedRestrictedDeclarationState(draft);
  const value = current === "yes" ? "true" : current === "no" ? "false" : "";
  const yesUnavailable = current !== "yes";
  const groupId = "decl-combined-restricted-label";
  const options = [
    ["true", "Yes", yesUnavailable],
    ["false", "No", false],
    ["", "Not reviewed", false],
  ];
  return `<div class="form-field">
    <span class="meta-label" id="${escapeHtml(groupId)}">${escapeHtml(COMBINED_RESTRICTED_DECLARATION_LABEL)}</span>
    <div class="seg-control" role="radiogroup" aria-labelledby="${escapeHtml(groupId)}" data-bool-key="combinedRestricted">
      ${options
        .map(
          ([val, text, blocked]) =>
            `<button type="button" data-edit-action="true" role="radio" data-bool-value="${escapeHtml(val)}" aria-checked="${current === (val === "true" ? "yes" : val === "false" ? "no" : "unreviewed") ? "true" : "false"}" tabindex="${value === val ? "0" : "-1"}"${
              blocked
                ? ` disabled data-force-disabled="true" data-reason-elsewhere="true" title="${escapeHtml(COMBINED_RESTRICTED_YES_UNAVAILABLE_COPY)}"`
                : ""
            }>${escapeHtml(text)}</button>`,
        )
        .join("")}
    </div>
    ${
      yesUnavailable
        ? ""
        : factHtml("A stored declaration is Yes: choose No only when all five are confirmed No", { tone: "warn" })
    }
  </div>`;
}

function parseBoolButton(value) {
  if (value === "true") return true;
  if (value === "false") return false;
  return null;
}

function applyDeclarationChoice(value) {
  if (!state.detailsDraft) return;
  if (value === true) return;
  state.detailsDraft = applyCombinedRestrictedDeclaration(state.detailsDraft, value);
}

function renderOverview() {
  const host = $("tab-overview");
  // The status card and the stage board are painted by the programme layer; line warnings belong to the Composition tab.
  host.innerHTML = `<div id="eapWsStatus" class="eap-ws-status" aria-live="polite"></div>`;
  programme?.paintWorkspace();
}

/**
 * Standard wording shows in an empty box by default. It goes into the draft and its baseline alike, so opening a product
 * saves nothing; it is written with the next save or approval of that card.
 */
function applyStandardWording(draft, baseline, key, wording, allowed) {
  const written = (value) => {
    const text = safeText(value);
    const machine = text.startsWith("Organisational e-Aushadhi prefill") && !text.includes("\n");
    return text && !machine;
  };
  if (!allowed || !draft || written(draft[key]) || written(baseline?.[key])) return;
  draft[key] = wording;
  if (baseline) baseline[key] = wording;
}

/** Changing a step that another person saved for review would block its approval, so it is left exactly as saved. */
function wordingAllowed(stage, status) {
  if (isVerifiedStatus(status)) return false;
  if (normalizeReviewStatus(status) !== "IN_REVIEW") return true;
  return stageRow(stage)?.saved_by_me === true;
}

/** A small fact beside a field label; nothing is shown when there is nothing to say. */
function factHtml(text, { tone = "info", title = "", id = "" } = {}) {
  if (!safeText(text)) return "";
  return `<span class="ea-fact ea-fact--${tone}"${id ? ` id="${id}"` : ""}${title ? ` title="${escapeHtml(title)}"` : ""}>${escapeHtml(text)}</span>`;
}

/** The suggestion is worth showing only when it differs from what is selected. */
function suggestionFact(label, suggestedId, selectedId) {
  if (!safeText(label) || safeText(label) === "-" || /^no suggestion/i.test(label)) return "";
  if (suggestedId != null && optionId(suggestedId) === optionId(selectedId)) return "";
  return factHtml(`Suggested: ${label}`);
}

/** A short explanation behind a small "i", so the cards are not crowded with text. */
function tipHtml(title, text) {
  return `<button type="button" class="eap-info-btn ea-card-info" aria-label="About ${escapeHtml(title)}" aria-expanded="false" data-eap-info data-info-title="${escapeHtml(title)}" data-info-action="${escapeHtml(text)}"><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false"><circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 7.2v3.6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" fill="none"/><circle cx="8" cy="5" r=".9" fill="currentColor"/></svg></button>`;
}

/** Stage states in plain words. */
const DETAILS_APPROVAL_TIP = "Regulatory purpose, Composition title, Diseases / Conditions and Controlled declarations are approved together, with Approve on the Controlled declarations card. Reopen appears there once approved.";

function humanStatus(status) {
  const key = safeText(status).toUpperCase() || "PENDING";
  return { PENDING: "Not saved", IN_REVIEW: "Awaiting approval", VERIFIED: "Approved", REVIEW_REQUIRED: "Needs review" }[key] || key;
}

/**
 * Where each of the seven Product Details cards stands, in page order. The quick buttons and the Overview list both use
 * this, so they cannot disagree.
 */
function detailsCardStates() {
  const card = (title, state, label) => ({ title, state, label });
  const stage = (title, status, filled) => {
    const s = normalizeReviewStatus(status);
    if (isVerifiedStatus(status)) return card(title, "done", "Approved");
    if (s === "REVIEW_REQUIRED") return card(title, "attention", "Needs review");
    if (filled && s === "IN_REVIEW") return card(title, "waiting", "To approve");
    return card(title, "todo", filled ? "Filled in, not saved" : "To do");
  };
  const review = state.review || {};
  const draft = state.detailsDraft || detailsDraftFromReview(state.review);
  const cls = state.classificationDraft || classificationDraftFromReview(state.classification);
  const fields = state.dossierPortalFields || {};
  const answered = [draft.containsBhang, draft.containsOpium, draft.containsOtherNarcotic, draft.containsScheduleE1, draft.containsSelfGeneratedAlcohol]
    .every((v) => v === true || v === false);
  return [
    stage("Portal Classification", state.classification?.review_status, Boolean(cls.productTypeOptionId && cls.productCategoryOptionId)),
    stage("Regulatory purpose", review.review_status, Boolean(draft.permissionPurposeTermId)),
    // one card, two approvals: it shows whichever of the two is further from done
    [
      stage("Product description", review.review_status, Boolean(safeText(draft.compositionTitle) && safeText(draft.diseasesConditions))),
      stage("Product description", productDescriptionStatus(), Boolean(safeText(state.portalTextRow?.selected_portal_text))),
    ].sort((a, b) => ["attention", "todo", "waiting", "done"].indexOf(a.state) - ["attention", "todo", "waiting", "done"].indexOf(b.state))[0],
    stage("Pharmacological action", state.actionsReviewStatus, (actionsShown() || []).some((a) => safeText(a))),
    safeText(fields.remarks) && safeText(fields.portal_shelfmonth_route)
      ? card("Portal entry fields", "done", "Saved")
      : card("Portal entry fields", "todo", "Saves on approval"),
    stage("Controlled declarations", review.review_status, answered),
  ];
}

/** Where the ingredient lines stand, counted from the same lines and rules as the Composition tab. */
const isUnlinkedLine = (row) => state.unlinkedLineIds?.has(String(row?.source_composition_line_id)) === true;

const sameText = (a, b) => safeText(a).toLowerCase() === safeText(b).toLowerCase();

const LINK_ICONS = {
  link: "M6.8 9.2l2.4-2.4M7.2 4.8l.9-.9a2.8 2.8 0 0 1 4 4l-.9.9M8.8 11.2l-.9.9a2.8 2.8 0 0 1-4-4l.9-.9",
  yes: "M3 8.5l3.2 3.2L13 4.8",
  search: "M7 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm3.6-1.4L14 14",
  add: "M8 3v10M3 8h10",
  cancel: "M4 4l8 8M12 4l-8 8",
};

function linkButton(attrs, icon, label, primary = false) {
  return `<button type="button" class="icon-btn with-label ea-link-btn${primary ? " primary" : ""}" data-edit-action="true" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}" ${attrs}>${lineIcon(LINK_ICONS[icon])}<span class="ea-btn-label">${escapeHtml(label)}</span></button>`;
}

function identityOption(row) {
  const name = safeText(row.canonical_name);
  const scientific = safeText(row.scientific_name);
  return `<div class="ea-link-option"><span class="ea-link-name">${escapeHtml(name)}${scientific && !sameText(scientific, name) ? ` <i>${escapeHtml(scientific)}</i>` : ""}</span>${linkButton(`data-link-pick="${escapeHtml(String(row.ingredient_identity_id))}" data-link-name="${escapeHtml(name)}"`, "link", "Link", true)}</div>`;
}

/** First card of the line panel: whether the written ingredient is linked to the master list, and linking it. */
function linkCardHtml(row) {
  if (!state.unlinkedLineIds) return "";
  const id = escapeHtml(String(row.source_composition_line_id));
  const unlinked = isUnlinkedLine(row);
  const head = `<div class="ea-link-head"><span class="ea-link-title">${lineIcon("M6.8 9.2l2.4-2.4M7.2 4.8l.9-.9a2.8 2.8 0 0 1 4 4l-.9.9M8.8 11.2l-.9.9a2.8 2.8 0 0 1-4-4l.9-.9")}Ingredient link</span>${chip(unlinked ? "warning" : "success", unlinked ? "Required" : "Linked")}</div>`;
  if (!unlinked) {
    // a saved link stays changeable until the line is approved
    if (!canWrite() || isVerifiedStatus(row.review_status)) return `<section class="ea-link-card is-linked">${head}</section>`;
    return `<section class="ea-link-card is-linked" data-link-card="${id}">${head}<div class="ea-link-buttons">${linkButton('data-link-other aria-expanded="false"', "search", "Change link")}</div></section>`;
  }
  const note = !canWrite() ? "No entry linked yet." : isVerifiedStatus(row.review_status) ? "Reopen the line to link it." : "";
  if (note) return `<section class="ea-link-card">${head}<p class="ea-link-note">${note}</p></section>`;
  return `<section class="ea-link-card" data-link-card="${id}">${head}<p class="ea-link-note" data-link-loading>Loading...</p></section>`;
}

const lineIcon = (path) => `<svg class="ea-icon" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false"><path d="${path}" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

async function fillLinkCard(lineId) {
  const card = document.querySelector(`#compositionLineModalBody [data-link-card="${CSS.escape(String(lineId))}"]`);
  const line = (state.lines || []).find((row) => idsEqual(row.source_composition_line_id, lineId));
  if (!card || !line) return;
  const written = safeText(line.raw_ingredient_name);
  const scientific = safeText(line.raw_scientific_name);
  const productId = state.selectedProductId;
  const linked = card.classList.contains("is-linked");
  let found = linked ? { suggested: [], others: 0 } : state.linkCache.get(String(lineId));
  if (!found) {
    found = { suggested: [], others: 0 };
    try {
      if (scientific.length >= 2) found.suggested = (await searchIngredientIdentities(scientific)).filter((row) => sameText(row.scientific_name, scientific));
    } catch (err) {
      console.error("[eaushadhi] ingredient suggestion unavailable", err);
      found.unchecked = true; // without the check, adding is not offered
    }
    try {
      found.others = Number((await linkSameNameLines({ lineId }))?.found) || 0;
    } catch {
      found.others = 0; // the database action is not there: offer this line only
    }
    if (!found.unchecked) state.linkCache.set(String(lineId), found);
  }
  if (!card.isConnected || !idsEqual(state.selectedProductId, productId)) return;
  const { suggested, others } = found;
  const who = `<strong>${escapeHtml(written)}</strong>`;
  // One question, chosen by what the list already holds. Adding is offered only when the list has nothing
  // under this scientific name, so the same plant is not entered twice.
  let body;
  if (linked) {
    body = ""; // the "Change link" button is already on the card
  } else if (suggested.length === 1) {
    const match = safeText(suggested[0].canonical_name);
    const named = sameText(match, scientific) ? `<i>${escapeHtml(match)}</i>` : `<strong>${escapeHtml(match)}</strong> (<i>${escapeHtml(scientific)}</i>)`;
    body = `<p class="ea-link-ask">Is ${who} the same as ${named} in the ingredient list?</p>
      <div class="ea-link-buttons">${linkButton(`data-link-pick="${escapeHtml(String(suggested[0].ingredient_identity_id))}" data-link-name="${escapeHtml(match)}"`, "yes", "Yes, link it", true)}${linkButton('data-link-other aria-expanded="false"', "search", "No, choose another")}</div>`;
  } else if (suggested.length) {
    body = `<p class="ea-link-ask">Which entry is ${who}?</p><div class="ea-link-list">${suggested.map(identityOption).join("")}</div>
      <div class="ea-link-buttons">${linkButton('data-link-other aria-expanded="false"', "search", "None of these")}</div>`;
  } else if (found.unchecked) {
    body = `<p class="ea-link-ask">The ingredient list could not be checked for ${who}. Search it, or reopen this line to try again.</p>
      <div class="ea-link-buttons">${linkButton('data-link-other aria-expanded="false"', "search", "Search the list")}</div>`;
  } else {
    body = `<p class="ea-link-ask">${who}${scientific ? ` (<i>${escapeHtml(scientific)}</i>)` : ""} is not in the ingredient list yet.</p>
      <div class="ea-link-buttons">${linkButton(`data-link-pick="new" data-link-name="${escapeHtml(scientific || written)}"`, "add", "Add it and link", true)}${linkButton('data-link-other aria-expanded="false"', "search", "It is there under another name")}</div>`;
  }
  card.querySelector("[data-link-loading]")?.remove();
  card.insertAdjacentHTML("beforeend", `${body}
    <div class="ea-link-search" hidden>
      <input id="fldLinkSearch" class="sasv-control" type="search" autocomplete="off" placeholder="Type a name to search" aria-label="Search the ingredient list">
      <div id="linkResults" class="ea-link-list" aria-live="polite"></div>
    </div>
    ${others ? `<p class="ea-link-note">Your answer also applies to ${others} other line${others === 1 ? "" : "s"} written the same way.</p>` : ""}
    <p id="linkError" class="ea-line-error" role="alert" hidden></p>`);
  card.addEventListener("click", (event) => {
    const pick = event.target.closest("[data-link-pick]");
    if (pick) {
      void submitIngredientLink(card, lineId, pick.dataset.linkPick, others, pick.dataset.linkName);
      return;
    }
    const other = event.target.closest("[data-link-other]");
    if (other) {
      const search = card.querySelector(".ea-link-search");
      search.hidden = !search.hidden;
      other.setAttribute("aria-expanded", String(!search.hidden));
      if (!search.hidden) card.querySelector("#fldLinkSearch").focus();
    }
  });
  let timer = 0;
  let asked = 0;
  card.querySelector("#fldLinkSearch").addEventListener("input", (event) => {
    clearTimeout(timer);
    const query = event.target.value.trim();
    const request = ++asked;
    timer = setTimeout(async () => {
      let html = "";
      try {
        const rows = query.length >= 2 ? await searchIngredientIdentities(query) : [];
        html = rows.length ? rows.map(identityOption).join("") : query.length >= 2 ? '<p class="ea-link-note">Nothing found.</p>' : "";
      } catch (err) {
        html = `<p class="disabled-reason">${escapeHtml(userMessageForError(err))}</p>`;
      }
      const host = card.querySelector("#linkResults");
      if (host && request === asked) { host.innerHTML = html; applyPermissionUi(); }
    }, 250);
  });
  applyPermissionUi();
}

async function submitIngredientLink(card, lineId, pick, others, entry) {
  if (state.busy || !canWrite()) return;
  const showError = (text) => {
    const host = card.querySelector("#linkError");
    if (!host) return showToast(text, "error");
    host.textContent = text;
    host.hidden = !text;
  };
  showError("");
  const productId = state.selectedProductId;
  const written = safeText(state.lines.find((row) => idsEqual(row.source_composition_line_id, lineId))?.raw_ingredient_name);
  const all = others > 0;
  const confirmed = await openQcConfirm({
    title: pick === "new" ? "Add to the list and link?" : "Link this ingredient?",
    message: `${written} will be linked to \u201c${entry}\u201d${pick === "new" ? ", a new entry in the ingredient list" : ""}.${all ? ` ${others} other line${others === 1 ? "" : "s"} written the same way will be linked too.` : ""} You can change the link until the line is approved.`,
    okLabel: pick === "new" ? "Add and link" : "Link",
    cancelLabel: "Cancel",
    idPrefix: "linkIngredientConfirm",
    returnFocus: card.querySelector("[data-link-pick]"),
  });
  if (!confirmed || state.busy || !idsEqual(state.selectedProductId, productId)) return;
  // Settle any pending autosave first, so the line version sent is the current one.
  if (flushDebounced(autosaveTimers, `line:${lineId}`)) await autosaveLine(lineId);
  await waitLineIdle(lineId);
  const line = state.lines.find((row) => idsEqual(row.source_composition_line_id, lineId));
  if (!line) return;
  // A new entry is named by its scientific name, as the existing list is.
  const scientificName = safeText(line.raw_scientific_name);
  const name = scientificName || safeText(line.raw_ingredient_name);
  const buttons = card.querySelectorAll("[data-link-pick]");
  state.busy = true;
  buttons.forEach((button) => { button.disabled = true; });
  let linked = false;
  let extra = "";
  try {
    const identityId = pick === "new" ? (await createIngredientIdentity({ name, scientificName }))?.ingredient_identity_id : pick;
    await linkLineIdentity({ productId, lineId, identityId, rowVersion: line.row_version });
    linked = true;
    if (all) {
      try {
        const done = await linkSameNameLines({ lineId, identityId, apply: true });
        extra = ` ${done.linked} other line${done.linked === 1 ? "" : "s"} linked${done.skipped ? `, ${done.skipped} could not be changed` : ""}.`;
      } catch (err) {
        console.error("[eaushadhi] linking the other lines failed", err);
        extra = " The other lines were not linked.";
      }
    }
  } catch (err) {
    console.error("[eaushadhi] ingredient link failed", err);
    if (err instanceof EaushadhiRpcError && err.kind === ERROR_KIND.STALE) {
      await handleStale(err);
      showError("Someone else changed this first. The latest version was reloaded; check it and try again.");
    } else {
      showError(String(err?.original?.message || "").replace(/^[A-Z_]+: /, "") || userMessageForError(err));
    }
  } finally {
    state.busy = false;
    buttons.forEach((button) => { button.disabled = false; });
    applyPermissionUi();
  }
  if (!linked) return;
  showToast(`Ingredient linked.${extra} Review and approve the line again.`, "success");
  await reloadSelected({ preserveDrafts: true, restoreComposition: true, focusLineId: String(lineId) });
}

/** Set only for a classical product, once the database offers its book reference. */
const classicalEntry = () => (state.classicalReference?.product_id === Number(state.selectedProductId) ? state.classicalReference : null);

function compositionCardStates() {
  if (classicalEntry()) return classicalCardStates(classicalEntry());
  const lines = Array.isArray(state.lines) ? state.lines : [];
  // the same four rows for every product, with or without lines, so the Overview card never changes shape
  const count = (title, done, word) => ({ title, state: lines.length && done === lines.length ? "done" : "todo", label: lines.length ? `${done} of ${lines.length} ${word}` : "No lines yet" });
  const status = (row) => normalizeReviewStatus(row.review_status);
  return [
    ...(state.unlinkedLineIds && lines.length ? [count("Linked to ingredient list", lines.filter((row) => !isUnlinkedLine(row)).length, "linked")] : []),
    count("Source reference", lines.filter((row) => !lineSourceGaps(row).length).length, "set"),
    count("Portal selections", lines.filter((row) => lineSelectionsComplete(state.lineDrafts.get(optionId(row.source_composition_line_id)) || lineDraftFromRow(row))).length, "complete"),
    count("Saved for review", lines.filter((row) => ["IN_REVIEW", "VERIFIED"].includes(status(row))).length, "lines"),
    count("Approved", lines.filter((row) => status(row) === "VERIFIED").length, "lines"),
  ];
}

/** Active disease and condition terms, offered for picking. Free wording is still allowed. */
async function loadIndicationTerms() {
  if (state.indicationTerms) return;
  state.indicationTerms = [];
  try {
    const { data, error } = await supabase.from("therapeutic_indication")
      .select("ayurveda_sanskrit_term, modern_equivalent").eq("active", true).order("ayurveda_sanskrit_term").limit(1000);
    if (error) throw error;
    const seen = new Set();
    state.indicationTerms = (data || [])
      .map((row) => ({ value: safeText(row.ayurveda_sanskrit_term), label: safeText(row.ayurveda_sanskrit_term), hint: safeText(row.modern_equivalent) }))
      .filter((row) => row.label && !seen.has(row.label.toLowerCase()) && seen.add(row.label.toLowerCase()));
    if (state.indicationTerms.length && isProductMode() && state.tab === "details") renderDetails();
  } catch (err) {
    console.error("[eaushadhi] indication terms unavailable", err);
    state.indicationTerms = null;
  }
}

/** An autosave does not redraw the card, so its stage label is brought up to date here. */
function paintStageChip(autosaveId) {
  const status = {
    actionsAutosave: state.actionsReviewStatus,
    classificationAutosave: state.classification?.review_status,
    detailsAutosave: state.review?.review_status,
  }[autosaveId];
  if (!status) return;
  const chipEl = document.getElementById(autosaveId)?.closest(".section-card")?.querySelector(".section-title-row .status-chip");
  if (chipEl) chipEl.textContent = humanStatus(status);
}

/** The portal entry fields have no approval of their own, so values not yet saved go in with any approval on the tab. */
async function savePendingPortalFields() {
  if (!portalFieldsEditable() || safeText(state.dossierPortalFields?.portal_shelfmonth_route)) return;
  try {
    await persistPortalFields();
  } catch (err) {
    handleAutosaveError(err, "portalFields"); // the approval itself still goes ahead
  }
}

function paintQuickButtons() {
  refreshQuickButtons({ details: $("tab-details"), actions: $("tab-actions"), states: detailsCardStates() });
}

/** The pharmacological action panel sits inside Product Details, in the portal's order. It is moved out before the tab is redrawn. */
function detachActionsPanel() {
  const actions = $("tab-actions");
  const details = $("tab-details");
  if (actions && details?.contains(actions)) details.after(actions);
}

function placeActionsPanel() {
  const actions = $("tab-actions");
  const slot = $("detailsActionsSlot");
  if (actions && slot && !slot.contains(actions)) slot.append(actions);
}

function decorateDetails() {
  placeActionsPanel();
  enhanceProductDetails({
    details: $("tab-details"),
    actions: $("tab-actions"),
    productId: state.selectedProductId,
    states: detailsCardStates(),
    terms: state.indicationTerms || [],
    addTerm: canWrite() ? (typed) => addOrMapDisease(typed).catch(toastError) : null,
    notify: (message) => showToast(message, "info", 5200),
  });
  void loadIndicationTerms();
  void loadProductDiseaseMap();
}

function decorateActions() {
  enhancePharmActions({
    actions: $("tab-actions"),
    productId: state.selectedProductId,
    notify: (message) => showToast(message, "info", 5200),
  });
  paintQuickButtons();
}

function portalShelfmonthOptionsHtml(selectedValue) {
  const selected = safeText(selectedValue);
  const options = [
    `<option value="">Select route...</option>`,
    ...PORTAL_SHELFMONTH_ROUTE_OPTIONS.map(
      (item) =>
        `<option value="${escapeHtml(item.value)}"${
          selected === item.value ? " selected" : ""
        }>${escapeHtml(item.label)}</option>`,
    ),
  ];
  return options.join("");
}

function renderDetails() {
  const host = $("tab-details");
  const draft = state.detailsDraft || detailsDraftFromReview(state.review);
  const portalDraft = state.portalFieldsDraft || portalFieldsDraftFromRow(state.dossierPortalFields);
  const portalTextDraft = state.portalTextDraft || newPortalTextDraft(state.portalTextRow);
  const review = state.review || {};
  const locked = isVerifiedStatus(review.review_status);
  const portalEditable = portalFieldsEditable();
  const portalDisable = portalEditable ? "" : ' disabled aria-disabled="true" data-force-disabled="true"';
  const canonicalLocked = canonicalDiseasesLocked();
  const portalTextStatus = portalTextDraft.portalReviewStatus || "PENDING";
  const portalTextHint = portalTextBlockingReason();
  const portalReasonRequired = portalTextReasonRequired();
  const portalTextAvailable = state.portalTextRow != null;
  const disable = locked
    ? ' disabled aria-disabled="true" data-force-disabled="true"'
    : "";
  const detailsVerifyOk = canVerifyProductDetails(draft, {
    canEdit: canWrite(),
    saveStatus: state.detailsSaveStatus,
  });
  const detailsVerifyHint = productDetailsVerifyPendingCopy(draft, {
    saveStatus: state.detailsSaveStatus,
  });
  const detailsDecision = combineApproval(detailsVerifyOk, detailsVerifyHint, "details");
  const classDraft =
    state.classificationDraft || classificationDraftFromReview(state.classification);
  const classLocked = isVerifiedStatus(
    state.classification?.review_status ?? classDraft.reviewStatus,
  );
  const classDisable = classLocked
    ? ' disabled aria-disabled="true" data-force-disabled="true"'
    : "";
  const typeSelected = optionId(classDraft.productTypeOptionId);
  const childDisable = classDisable || (!typeSelected ? " disabled" : "");
  const classSuggestions = classificationSuggestionCopy(state.classification);
  const categoryUnloaded = classificationScopedOptionsUnloaded(
    state.classificationOptions.PRODUCT_CATEGORY,
    { productTypeSelected: Boolean(typeSelected) },
  );
  const subtypeUnloaded = classificationScopedOptionsUnloaded(
    state.classificationOptions.PRODUCT_SUBTYPE,
    { productTypeSelected: Boolean(typeSelected) },
  );
  const classVerifyOk = canVerifyClassification(classDraft, {
    canEdit: canWrite(),
    saveStatus: state.classificationSaveStatus,
    reviewStatus: state.classification?.review_status,
    categoryOptions: state.classificationOptions.PRODUCT_CATEGORY,
    subtypeOptions: state.classificationOptions.PRODUCT_SUBTYPE,
  });
  const classVerifyHint = classificationVerifyPendingCopy(classDraft, {
    saveStatus: state.classificationSaveStatus,
    reviewStatus: state.classification?.review_status,
    categoryOptions: state.classificationOptions.PRODUCT_CATEGORY,
    subtypeOptions: state.classificationOptions.PRODUCT_SUBTYPE,
  });
  const classDecision = combineApproval(classVerifyOk, classVerifyHint, "classification");
  const classStatus = normalizeReviewStatus(
    state.classification?.review_status ?? classDraft.reviewStatus,
  ) || "PENDING";
  applyStandardWording(state.classificationDraft, state.classificationBaseline, "reviewNotes",
    STANDARD_WORDING.fldClassNotes, wordingAllowed("classification", state.classification?.review_status));
  applyStandardWording(state.detailsDraft, state.detailsBaseline, "reviewNotes",
    STANDARD_WORDING.fldReviewNotes, wordingAllowed("details", review.review_status));
  applyStandardWording(state.portalFieldsDraft, state.portalFieldsBaseline, "portalShelfmonthRoute",
    "RegularAsPerClause", portalEditable);
  applyStandardWording(state.portalFieldsDraft, state.portalFieldsBaseline, "remarks",
    STANDARD_WORDING.fldPortalRemarks, portalEditable);
  detachActionsPanel();
  host.innerHTML = `
    <div class="section-card${classLocked ? " is-verified" : ""}" id="portalClassificationCard">
      <div class="ux6-section-head">
      <div class="section-title-row" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
        <h3 class="section-title" style="margin:0">Portal Classification</h3>
        ${chip(reviewStatusChipClass(classStatus), humanStatus(classStatus))}
        ${tipHtml("Portal Classification", "The portal asks for its own Type, Category and Sub Type. " + CLASSIFICATION_SUBTYPE_INDEPENDENCE_NOTE)}
      </div>
      <div class="ux6-section-actions">
      ${autosaveHtml(state.classificationSaveStatus, "classificationAutosave")}
      ${stageSaverHtml("classification")}
      <div class="action-row">
        ${
          classLocked
            ? `${
          preEntryReopenButton({
            kind: "classification",
            id: "btnReopenClassification",
            label: "Reopen Portal Classification",
          })
        }`
            : `<button type="button" class="icon-btn with-label primary ea-btn ea-btn--primary" id="btnVerifyClassification" data-edit-action="true"${
                classDecision.ok ? "" : " data-force-disabled=\"true\""
              }${classDecision.code ? ` data-block-code="${escapeHtml(classDecision.code)}"` : ""}${
                classDecision.reason ? ` title="${escapeHtml(classDecision.reason)}"` : ""
              }>Approve</button>`
        }
      </div>
      ${
        classLocked
          ? ""
          : `<p class="disabled-reason" id="classificationVerifyHint"${classDecision.reason ? "" : " hidden"}>${escapeHtml(classDecision.reason)}</p>`
      }
      </div>
      </div>
      ${approvalNoticeHtml("classification")}
      ${classLocked ? lockNoteHtml() : ""}
      <div class="form-grid ux6-classification-grid">
      <div class="form-field">
        <label for="fldClassProductType">Product Type</label>
        <select id="fldClassProductType" class="sasv-control" data-edit-action="true" data-classification-field="type"${classDisable}>
          ${classificationOptionHtml(state.classificationOptions.PRODUCT_TYPE, classDraft.productTypeOptionId)}
        </select>
        ${suggestionFact(classSuggestions.productType, state.classification?.suggested_product_type_option_id, classDraft.productTypeOptionId)}
      </div>
      <div class="form-field">
        <label for="fldClassCategory">Category / Dosage Form</label>
        <select id="fldClassCategory" class="sasv-control" data-edit-action="true" data-classification-field="category"${childDisable}>
          ${classificationOptionHtml(state.classificationOptions.PRODUCT_CATEGORY, classDraft.productCategoryOptionId, {
            emptyLabel: categoryUnloaded ? CLASSIFICATION_OPTIONS_UNLOADED_COPY : "Select...",
            domain: "PRODUCT_CATEGORY",
          })}
        </select>
        ${suggestionFact(classSuggestions.productCategory, state.classification?.suggested_product_category_option_id, classDraft.productCategoryOptionId)}
        ${
          categoryUnloaded
            ? factHtml(CLASSIFICATION_OPTIONS_UNLOADED_COPY, { tone: "warn", id: "classCategoryUnloadedNote" })
            : ""
        }
      </div>
      <div class="form-field">
        <label for="fldClassSubtype">Portal Sub Type</label>
        <select id="fldClassSubtype" class="sasv-control" data-edit-action="true" data-classification-field="subtype"${childDisable}>
          ${classificationSubtypeOptionHtml(classDraft, { optionsUnloaded: subtypeUnloaded })}
        </select>
        ${suggestionFact(classSuggestions.productSubtype, state.classification?.suggested_product_subtype_option_id, classDraft.productSubtypeOptionId)}
        ${
          subtypeUnloaded
            ? factHtml(CLASSIFICATION_OPTIONS_UNLOADED_COPY, { tone: "warn", id: "classSubtypeUnloadedNote" })
            : ""
        }
      </div>
      </div>
      <div class="form-field">
        <label for="fldClassNotes">Review Notes</label>
        <textarea id="fldClassNotes" class="sasv-control" rows="1" data-edit-action="true" data-classification-field="notes"${classDisable}>${escapeHtml(classDraft.reviewNotes || "")}</textarea>
      </div>

    </div>
    <div class="ux6-details-pair">
    <div class="section-card${locked ? " is-verified" : ""}">
      <div class="ux6-section-head">
      <div class="section-title-row">
        <h3 class="section-title">Regulatory purpose</h3>
        ${chip(reviewStatusChipClass(review.review_status), humanStatus(review.review_status))}
        ${tipHtml("Regulatory purpose", DETAILS_APPROVAL_TIP)}
      </div>
      </div>
      ${locked ? lockNoteHtml() : ""}
      <div class="form-field">
        <label for="fldPurpose">Permission Purpose</label>
        <select id="fldPurpose" class="sasv-control" data-edit-action="true"${disable}>${optionHtml(state.catalogs.permissionPurposeOptions, draft.permissionPurposeTermId)}</select>
        ${suggestionFact(review.suggested_permission_purpose_label, review.suggested_permission_purpose_term_id, draft.permissionPurposeTermId)}
      </div>
    </div>
    <div class="section-card${locked ? " is-verified" : ""}">
      <div class="ux6-section-head">
      <div class="section-title-row">
        <h3 class="section-title">Product description</h3>
        ${chip(reviewStatusChipClass(productDescriptionStatus()), humanStatus(productDescriptionStatus()))}
        ${tipHtml("Portal text", "It fills itself from Diseases / Conditions and cannot be typed in, and approving it approves only this text. Only this version is typed into the government portal, which accepts up to 100 characters. The entered Diseases / Conditions text is kept as it is.")}
      </div>
      ${portalTextAvailable ? `<div class="ux6-section-actions">
      ${autosaveHtml(state.portalTextSaveStatus, "portalTextAutosave")}
      <div class="action-row">
        <button type="button" class="icon-btn with-label primary ea-btn ea-btn--primary" id="btnVerifyPortalDiseases" data-edit-action="true" data-reason-elsewhere="true"${
          portalTextHint ? ` data-force-disabled="true" title="${escapeHtml(portalTextHint)}"` : ""
        }>Approve</button>
      </div>
      <p class="disabled-reason" id="portalDiseasesHint"${portalTextHint ? "" : " hidden"}>${escapeHtml(portalTextHint)}</p>
      </div>` : ""}
      </div>
      <div class="form-field">
        <label for="fldTitle">Composition Title</label>
        <input id="fldTitle" class="sasv-control" data-edit-action="true" value="${escapeHtml(draft.compositionTitle || "")}"${disable} />
      </div>
      <div class="form-field">
        <label for="fldDiseases">Diseases / Conditions</label>
        <textarea id="fldDiseases" class="sasv-control" rows="2" data-edit-action="true"${disable}${
          canonicalLocked ? " readonly" : ""
        }>${escapeHtml(draft.diseasesConditions || "")}</textarea>
        ${
          canonicalLocked
            ? factHtml(currentPortalStage() === "started" ? "Locked: correct the portal text below" : "", { tone: "warn", title: `Portal entry has begun (${normalizeEntryStatus(state.queueRow?.entry_status)}).` })
            : ""
        }
      </div>
      <div id="portalDiseasesCard" class="ea-portal-text${isVerifiedStatus(portalTextStatus) || portalTextEntryLocked() ? " is-locked" : ""}">
      ${
        portalTextAvailable
          ? `
      <div class="form-grid ux6-entry-grid">
      <div class="form-field">
        <label for="fldPortalDiseases">Portal Diseases / Conditions</label>
        <textarea id="fldPortalDiseases" class="sasv-control" rows="2" data-edit-action="true" placeholder="Fills from Diseases / Conditions"${
          canonicalLocked ? "" : ' readonly data-auto="true"'
        }>${escapeHtml(portalTextDraft.editableText || "")}</textarea>
        ${
          safeText(portalTextDraft.canonicalText || draft.diseasesConditions) !== safeText(portalTextDraft.editableText)
            ? factHtml(`Entered text: ${safeText(portalTextDraft.canonicalText || draft.diseasesConditions)}`)
            : ""
        }
        ${
          safeText(portalTextDraft.suggestedPortalText) !== safeText(portalTextDraft.editableText)
            ? factHtml(safeText(portalTextDraft.suggestedPortalText) ? `Suggested: ${portalTextDraft.suggestedPortalText}` : "")
            : ""
        }
      </div>
      <div class="form-field${portalReasonRequired ? "" : " ea-hidden"}">
        <label for="fldPortalDiseasesReason">Reason for this correction${portalReasonRequired ? " (required)" : ""}</label>
        <textarea id="fldPortalDiseasesReason" class="sasv-control" rows="2" data-edit-action="true">${escapeHtml(portalTextDraft.reason || "")}</textarea>
      </div>
      </div>
`
          : factHtml("Portal text is not available for this product yet", { tone: "warn" })
      }
      </div>
    </div>
    </div>
    <div id="detailsActionsSlot"></div>
    <div class="section-card${portalTextEntryLocked() || locked ? " is-locked" : ""}">
      <div class="ux6-section-head">
        <div class="section-title-row">
          <h3 class="section-title">Portal entry fields</h3>
          ${tipHtml("Portal entry fields", "These are typed into the government portal. A change saves by itself; the standard values are saved with your next approval.")}
          ${portalEditable ? "" : factHtml(locked || currentPortalStage() === "update" ? "Locked: reopen Product Details to change" : "Locked: portal entry has begun", { tone: "warn" })}
        </div>
        ${portalEditable && !safeText(state.dossierPortalFields?.portal_shelfmonth_route)
          ? factHtml("Saves with your next approval", { id: "portalFieldsPending" })
          : ""}
        ${autosaveHtml(state.portalFieldsSaveStatus, "portalFieldsAutosave")}
      </div>
      <div class="form-grid ux6-entry-grid">
      <div class="form-field">
        <label for="fldPortalRemarks">Portal Remarks</label>
        <textarea id="fldPortalRemarks" class="sasv-control" rows="2" data-edit-action="true" placeholder="Required before portal entry"${portalDisable}>${escapeHtml(portalDraft.remarks || "")}</textarea>
      </div>
      <div class="form-field">
        <label for="fldPortalShelfmonthRoute">Shelf-life Route</label>
        <select id="fldPortalShelfmonthRoute" class="sasv-control" data-edit-action="true"${portalDisable}>
          ${portalShelfmonthOptionsHtml(portalDraft.portalShelfmonthRoute)}
        </select>
      </div>
      </div>
    </div>
    <div class="section-card${locked ? " is-verified" : ""}">
      <div class="ux6-section-head">
      <div class="section-title-row">
        <h3 class="section-title">Controlled declarations</h3>
        ${chip(reviewStatusChipClass(review.review_status), humanStatus(review.review_status))}
        ${tipHtml("Controlled declarations", `SASV in-scope products are recorded as No. An unanswered item stays Not reviewed. Changes save automatically. ${DETAILS_APPROVAL_TIP}`)}
      </div>
      <div class="ux6-section-actions">
      ${autosaveHtml(state.detailsSaveStatus, "detailsAutosave")}
      ${stageSaverHtml("details")}
      <div class="action-row">
        ${
          locked
            ? `${
          preEntryReopenButton({
            kind: "details",
            id: "btnReopenDetails",
            label: "Reopen Product Details",
          })
        }`
            : `<button type="button" class="icon-btn with-label primary ea-btn ea-btn--primary" id="btnVerifyDetails" data-edit-action="true"${
                detailsDecision.ok ? "" : " data-force-disabled=\"true\""
              }${detailsDecision.code ? ` data-block-code="${escapeHtml(detailsDecision.code)}"` : ""}${
                detailsDecision.reason ? ` title="${escapeHtml(detailsDecision.reason)}"` : ""
              }>Approve</button>`
        }
      </div>
      ${
        locked
          ? ""
          : `<p class="disabled-reason" id="detailsVerifyHint"${detailsDecision.reason ? "" : " hidden"}>${escapeHtml(detailsDecision.reason)}</p>`
      }
      </div>
      </div>
      ${approvalNoticeHtml("details")}
      <div class="form-grid ux6-entry-grid ux6-declare-grid">
      ${combinedDeclarationControl(draft)}
      <div class="form-field">
        <label for="fldReviewNotes">Review notes (for your team, not sent to the portal)</label>
        <textarea id="fldReviewNotes" class="sasv-control" rows="1" data-edit-action="true"${disable}>${escapeHtml(draft.reviewNotes || "")}</textarea>
      </div>
      </div>

    </div>`;
  if (locked) {
    host.querySelectorAll("[data-bool-value]").forEach((el) => {
      el.disabled = true;
      el.dataset.forceDisabled = "true";
    });
  }
  syncPortalTextUi();
  applyPermissionUi();
  decorateDetails();
}

function renderCompositionLegacy() {
  const host = $("tab-composition");
  const filtered = filterCompositionLines(state.lines, state.issues, state.compositionView);
  const executionPanel = compositionPortalExecutionHtml();
  const count = $("compositionRowCount");
  if (count) count.textContent = `${filtered.length} of ${state.lines.length}`;
  if (!state.lines.length) {
    host.innerHTML = `${executionPanel}<div class="section-card empty-state">No composition lines returned for this product.</div>`;
    return;
  }
  if (!filtered.length) {
    host.innerHTML = `${executionPanel}<div class="section-card empty-state">
      <p>No ingredient lines match the current composition filters.</p>
      <button type="button" class="icon-btn with-label" id="btnClearCompositionFilters">Clear filters</button>
    </div>`;
    return;
  }
  const specs = portalFieldSpecs();
  const labels = {
    INGREDIENT_TYPE: "Ingredient Type",
    INGREDIENT_FORM: "Ingredient Form",
    PART_USED: "Part Used",
    MEASUREMENT_UNIT: "Unit",
  };
  host.innerHTML = executionPanel + filtered
    .map((row) => {
      const id = optionId(row.source_composition_line_id);
      const draft = state.lineDrafts.get(id) || lineDraftFromRow(row);
      const lineIssues = issuesForLine(state.issues, id);
      const hasBlocker = lineIssues.some((issue) => severityRank(issue.severity) >= 3);
      const hasError = lineIssues.some((issue) => severityRank(issue.severity) === 2);
      const topSev = lineIssues
        .slice()
        .sort((a, b) => severityRank(b.severity) - severityRank(a.severity))[0];
      const locked = isVerifiedStatus(row.review_status);
      applyLineNoteWording(id, draft, row);
      const lockedControlAttrs = locked
        ? ' disabled aria-disabled="true" data-force-disabled="true"'
        : "";
      const fields = specs
        .map((spec) => {
          const selectedNow = draft[spec.draftKey];
          const fieldId = `line-${id}-${spec.draftKey}`;
          const provenance = resolveFieldProvenance({
            reviewStatus: row.review_status,
            selectedId: selectedNow,
            suggestedId: row[spec.suggestedKey],
            suggestionBasis: row.suggestion_basis,
            fieldKey: SUGGESTION_FIELD_KEYS[spec.domain],
          });
          return `<div class="portal-field form-field">
            <label for="${escapeHtml(fieldId)}">${escapeHtml(labels[spec.domain] || spec.domain)}</label>
            <select id="${escapeHtml(fieldId)}" class="sasv-control" data-edit-action="true" data-line-id="${escapeHtml(id)}" data-draft-key="${escapeHtml(spec.draftKey)}"${lockedControlAttrs}>
              ${optionHtml(state.catalogs.portalOptions[spec.domain], selectedNow)}
            </select>
            ${provenanceChipHtml(id, spec.draftKey, provenance)}
          </div>`;
        })
        .join("");
      const qty = formatRawQuantityDisplay(row.raw_quantity_text, row.raw_unit_text);
      const scientific = escapeHtml(safeText(row.raw_scientific_name));
      const notesId = `line-${id}-reviewNotes`;
      const canResolve = !locked && lineHasResolvableSourceIssue(state.issues, id);
      const canCorrect = canCorrectWorkingSourceLine({
        reviewStatus: row.review_status,
        approvedFormulationPresent: state.evidence?.approved_formulation_present,
      });
      const saveStatus = state.lineSaveStatus.get(String(id)) || "";
      const lineVerifyHint = lineVerifyPendingCopy({
        row,
        draft,
        issues: state.issues,
        lineId: id,
        reviewStatus: row.review_status,
        saveStatus,
      });
      const lineVerifyOk = canVerifyCompositionLine({
        row,
        draft,
        issues: state.issues,
        lineId: id,
        reviewStatus: row.review_status,
        saveStatus,
        canEdit: canWrite(),
      });
      const lineDecision = combineApproval(lineVerifyOk, lineVerifyHint, "line", id);
      const saveReviewUi = lineSaveForReviewUi({
        reviewStatus: row.review_status,
        draft,
        baseline: state.lineBaselines.get(String(id)),
        stageRow: stageRow("line", id),
        canWrite: canWrite(),
        busy: state.busy,
      });
      const resolved = state.resolvedSourceByLine.get(String(id));
      const reference = row.referenceMapping || null;
      const sourceReference = row.raw_reference_text || reference?.source_reference_examples?.[0] || "-";
      const referenceReady = reference?.reference_ready === true;
      const referenceStatus = referenceGovernanceLabel(reference);
      const hasWording = sourceReference !== "-";
      const referenceBlock = `<section class="ea-ref-block${reference ? "" : " is-blocked"}"${reference ? ` data-reference-mapping-id="${escapeHtml(reference.mapping_id)}"` : ""}>
        <div class="ea-ref-head"><span class="portal-mapping-label">Source reference</span>${locked ? "" : `<button type="button" class="icon-btn with-label ea-ref-set" data-edit-action="true" data-set-reference="${escapeHtml(id)}">${hasWording ? "Change" : "Set"}</button>`}</div>
        <dl class="ea-ref-rows">
          <dt>This line</dt><dd>${hasWording ? escapeHtml(sourceReference) : "Not set"}<span data-ref-detail="${escapeHtml(id)}"></span></dd>
          <dt data-ref-record-label hidden>Product record</dt><dd data-ref-record hidden></dd>
          <dt>Government portal entry</dt><dd title="${escapeHtml(referenceStatus)}">${reference?.portal_label ? escapeHtml(reference.portal_label) : "Not matched yet"}${reference && !referenceReady ? ` \u00b7 Mapping status: ${escapeHtml(referenceStatus)}` : ""}</dd>
        </dl>
      </section>`;
      const actionButtons = locked
        ? `${lockNoteHtml()}
          ${preEntryReopenButton({
            kind: "line",
            lineId: id,
            id: `btn-reopen-${id}`,
            label: "Reopen for correction",
            dataAttribute: ` data-line-reopen="${escapeHtml(id)}"`,
            withIcon: true,
          })}
          ${postEntryIngredientFormReconcileButton(id)}`
        : `${saveReviewUi.visible && saveReviewUi.label !== LINE_SAVED_FOR_REVIEW_LABEL
          ? `<button type="button" class="icon-btn with-label ea-line-btn" data-edit-action="true" aria-label="${escapeHtml(saveReviewUi.label)}" data-line-save="${escapeHtml(id)}"${
              saveReviewUi.enabled ? "" : " data-force-disabled=\"true\""
            }${saveReviewUi.title ? ` title="${escapeHtml(saveReviewUi.title)}"` : ""}><svg class="ea-icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><path d="M3 2.5h8l2.5 2.5v8.5h-11v-11Zm2 0V6h5V2.5M5 13.5V9.5h6v4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg><span class="ea-btn-label">${escapeHtml(saveReviewUi.label)}</span></button>`
          : ""}
          <button type="button" class="icon-btn with-label primary ea-line-btn" data-edit-action="true" aria-label="Approve" data-line-verify="${escapeHtml(id)}"${
            lineDecision.ok ? "" : " data-force-disabled=\"true\""
          }${lineDecision.code ? ` data-block-code="${escapeHtml(lineDecision.code)}"` : ""}${
            lineDecision.reason ? ` title="${escapeHtml(lineDecision.reason)}"` : ""
          }><svg class="ea-icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M5.2 8.2l2 2 3.7-4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg><span class="ea-btn-label">Approve</span></button>
          ${canCorrect
            ? `<button type="button" class="icon-btn with-label ea-line-btn" data-edit-action="true" id="btn-correct-${escapeHtml(id)}" data-source-correct="${escapeHtml(id)}" title="Edit the current working source before approval." aria-label="Correct source"><svg class="ea-icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><path d="M10.8 2.7l2.5 2.5-7.6 7.6-3.2.7.7-3.2 7.6-7.6Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg><span class="ea-btn-label">Correct source</span></button>`
            : ""}
          <button type="button" class="icon-btn with-label ea-line-btn ea-line-remove" data-edit-action="true" aria-label="Remove line" title="Remove this line from the composition" data-line-remove="${escapeHtml(id)}"><svg class="ea-icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><path d="M3 4.5h10M6.5 4V2.8h3V4M4.5 4.5l.6 8.7h5.8l.6-8.7M6.8 7v4M9.2 7v4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg><span class="ea-btn-label">Remove line</span></button>`;
      return `<article class="line-card${hasBlocker ? " has-blocker" : hasError ? " has-error" : ""}${locked ? " is-verified" : ""}" data-line-id="${escapeHtml(id)}">
        ${
          resolved
            ? `<div class="line-resolution">Governed source resolution: ${joinHtmlParts([
                escapeHtml(resolved.identity),
                escapeHtml(resolved.part),
              ])}</div>`
            : ""
        }
        ${linkCardHtml(row)}
        <span class="portal-mapping-label">Portal mapping</span>
        <div class="portal-fields">${fields}</div>
        ${referenceBlock}
        <div class="line-notes-row">
          <label class="visually-hidden" for="${escapeHtml(notesId)}">Notes</label>
          <textarea id="${escapeHtml(notesId)}" class="sasv-control" rows="2" data-edit-action="true" data-line-id="${escapeHtml(id)}" data-draft-key="reviewNotes" placeholder="Notes" aria-label="Notes"${lockedControlAttrs}>${escapeHtml(splitLineNotes(draft.reviewNotes).own)}</textarea>
          ${lineHistoryHtml(draft.reviewNotes)}
          ${autosaveHtml(saveStatus, `line-save-${id}`)}
        </div>
        <div class="line-action-layout">
          <div class="line-action-buttons">${actionButtons}${canResolve ? `<button type="button" class="icon-btn with-label source-resolve-btn" data-edit-action="true" id="btn-resolve-${escapeHtml(id)}" data-source-resolve="${escapeHtml(id)}">Resolve source issue</button>` : ""}</div>
        </div>
        <div class="line-footer-message-source">${stageSaverHtml("line", id)}<span class="disabled-reason line-decision-message"${lineDecision.reason ? ` title="${escapeHtml(lineDecision.reason)}"` : " hidden"}>${escapeHtml(lineDecision.reason || "")}</span></div>
        ${
          lineIssues.length
            ? `<div class="line-issues">${renderIssues(lineIssues, "")}</div>`
            : ""
        }
      </article>`;
    })
    .join("");
  applyPermissionUi();
}

function compositionMappingSummary(row, lineId) {
  const draft = state.lineDrafts.get(String(lineId)) || lineDraftFromRow(row);
  if (!lineSelectionsComplete(draft)) return { label: "Needs mapping", tone: "warning" };
  if (row?.referenceMapping?.reference_ready !== true) {
    return { label: "Reference pending", tone: "warning" };
  }
  return { label: "Mapping complete", tone: "neutral" };
}

function compositionFilteredLines() {
  return filterCompositionLines(state.lines, state.issues, state.compositionView);
}

/** Composition review states in plain words. */
function compositionReviewLabel(status) {
  const key = safeText(status).toUpperCase() || "PENDING";
  return { PENDING: "Pending", IN_REVIEW: "In review", VERIFIED: "Approved", REVIEW_REQUIRED: "Needs review" }[key] || key;
}

function compositionTableRowHtml(row) {
  const id = optionId(row.source_composition_line_id);
  const issues = issuesForLine(state.issues, id);
  const top = issues.slice().sort((a, b) => severityRank(b.severity) - severityRank(a.severity))[0];
  const mapping = compositionMappingSummary(row, id);
  const ingredient = sourceFieldDisplay(row.raw_ingredient_name);
  const scientific = safeText(row.raw_scientific_name);
  const quantity = formatRawQuantityDisplay(row.raw_quantity_text, row.raw_unit_text) || "-";
  const flags = [
    isUnlinkedLine(row) ? chip("warning", "Not linked") : "",
    top ? chip(severityRank(top.severity) >= 2 ? "danger" : "warning", severityLabel(top.severity)) : "",
  ].join("");
  const attention = flags || '<span class="visually-hidden">Clear</span>';
  const tone = top && severityRank(top.severity) >= 2 ? "danger" : reviewStatusChipClass(row.review_status);
  return `<tr class="composition-table-row${isVerifiedStatus(row.review_status) ? " is-verified" : ""}" data-tone="${escapeHtml(tone)}" data-line-id="${escapeHtml(id)}" tabindex="-1" aria-haspopup="dialog" aria-label="Open line ${escapeHtml(displayText(row.source_row_no))}: ${escapeHtml(ingredient)}">
    <td class="composition-col-line">${escapeHtml(displayText(row.source_row_no))}</td>
    <td class="composition-col-ingredient"><span class="line-ingredient">${escapeHtml(ingredient)}</span></td>
    <td class="composition-col-botanical">${scientific ? `<span class="line-scientific">${escapeHtml(scientific)}</span>` : "-"}</td>
    <td class="composition-col-part" data-label="Part used">${escapeHtml(sourceFieldDisplay(row.raw_part_used))}</td>
    <td class="composition-col-quantity" data-label="Quantity">${escapeHtml(quantity)}</td>
    <td class="composition-col-mapping" data-label="Mapping">${chip(mapping.tone, mapping.label)}</td>
    <td class="composition-col-review">${chip(reviewStatusChipClass(row.review_status), compositionReviewLabel(row.review_status))}</td>
    <td class="composition-col-attention">${attention}</td>
  </tr>`;
}

function visibleCompositionRows() {
  return Array.from(document.querySelectorAll("#compositionTableBody tr[data-line-id]"));
}

function applyCompositionRowRoving() {
  const rows = visibleCompositionRows();
  if (!rows.length) return null;
  const wanted = String(state.compositionView.focusedLineId || "");
  const active = rows.find((row) => String(row.dataset.lineId) === wanted) || rows[0];
  rows.forEach((row) => {
    row.tabIndex = row === active ? 0 : -1;
    row.classList.toggle("is-focused", row === active);
  });
  state.compositionView.focusedLineId = active.dataset.lineId;
  return active;
}

function focusCompositionRow(lineId, { scroll = true } = {}) {
  if (lineId != null) state.compositionView.focusedLineId = String(lineId);
  const filtered = compositionFilteredLines();
  const index = filtered.findIndex((row) => idsEqual(row.source_composition_line_id, lineId));
  if (index >= state.compositionView.renderedCount) {
    state.compositionView.renderedCount = Math.ceil((index + 1) / QUEUE_RENDER_CHUNK) * QUEUE_RENDER_CHUNK;
    renderComposition();
  }
  const active = applyCompositionRowRoving();
  active?.focus(scroll ? undefined : { preventScroll: true });
  if (scroll) active?.scrollIntoView({ block: "nearest" });
  return active;
}

function sourceReferenceToolbarHtml() {
  const reason = canWrite() ? "" : "e-Aushadhi Automation permission is required.";
  return `<div class="composition-reference-toolbar">
    <button type="button" id="btnSetSourceReference" class="icon-btn with-label ea-btn ea-btn--soft"${reason ? " disabled" : ""} aria-label="Set source reference" title="${escapeHtml(reason || "Set source reference")}"><svg class="ea-icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><path d="M8 4C6.6 3 4.7 2.8 2.5 3v9.5c2.2-.2 4.1 0 5.5 1 1.4-1 3.3-1.2 5.5-1V3C11.3 2.8 9.4 3 8 4Zm0 0v9.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg><span class="ea-btn-label">Set source reference</span></button>
  </div>`;
}

/** Lines the signed-in person may actually approve: never the ones they saved themselves. */
function reviewedLinesSummary() {
  const summary = summarizeVerifyReviewedLines(state.lines, state.lineDrafts, state.issues);
  const eligible = summary.eligible.filter((id) => !stageGate("line", id));
  const gated = summary.eligible.find((id) => stageGate("line", id));
  return { ...summary, eligible, gateReason: eligible.length || !gated ? "" : stageGate("line", gated).userMessage };
}

function renderCompositionToolbarActions() {
  const host = $("compositionToolbarActions");
  if (host) host.innerHTML = sourceReferenceToolbarHtml();
  const batchRunning = state.verifyReviewed.running === true;
  const approve = $("btnVerifyReviewedLines");
  if (approve) {
    const reviewed = reviewedLinesSummary();
    const nothing = reviewed.eligible.length === 0;
    const allowed = canWrite() && !batchRunning && !nothing;
    const reason = !canWrite()
      ? "e-Aushadhi Automation permission is required."
      : batchRunning
        ? "An action is already in progress."
        : nothing
          ? reviewed.gateReason || "Nothing to approve yet: a line must be saved for review, with its source reference and portal selections, and have no open issue."
          : "";
    approve.disabled = !allowed;
    // the shared permission pass re-enables anything not marked
    approve.dataset.forceDisabled = allowed ? "false" : "true";
    approve.setAttribute("aria-disabled", allowed ? "false" : "true");
    approve.classList.toggle("ea-btn--primary", canWrite());
    approve.classList.toggle("ea-btn--secondary", !canWrite());
    approve.title = reason || "Approve reviewed lines";
    const hint = $("btnVerifyReviewedLinesHint");
    if (hint) {
      if (!allowed && reason) {
        hint.hidden = false;
        hint.textContent = reason;
        approve.setAttribute("aria-describedby", "btnVerifyReviewedLinesHint");
      } else {
        hint.hidden = true;
        hint.textContent = "";
        approve.removeAttribute("aria-describedby");
      }
    }
  }
  const confirm = $("verifyReviewedConfirm");
  if (confirm && batchRunning) {
    confirm.disabled = true;
    confirm.setAttribute("aria-disabled", "true");
  }
}

function openReferenceWindow(trigger, focusLineId = null) {
  return openLineReferenceWindow({
    productId: state.selectedProductId,
    focusLineId,
    trigger,
    canAddRecord: state.myRoles?.is_approver === true,
    beforeApply: () => flushAllLineAutosaves(),
    onApplied: async (result) => {
      productReferences.productId = null;
      const openLine = state.compositionModalLineId;
      await reloadSelected({ preserveDrafts: false, restoreComposition: true, focusLineId: openLine });
      showToast(`${Number(result?.applied_count) || 0} lines updated. They need saving for review again.`, "success");
    },
  });
}

function renderComposition({ resetChunk = false, preserveModal = true } = {}) {
  const host = $("tab-composition");
  if (!host) return;
  const priorTableScroll = $("compositionTableScroll")?.scrollTop ?? state.compositionView.scrollTop ?? 0;
  renderCompositionToolbarActions();
  syncProductLock();
  // a classical product has no lines here: no search, filters or line buttons, just the one portal row
  const classical = classicalEntry();
  if (state.tab === "composition" && $("compositionFilters")) $("compositionFilters").hidden = Boolean(classical);
  if (classical) {
    if (state.compositionModalLineId) closeCompositionLineModalNow();
    host.innerHTML = compositionPortalExecutionHtml();
    return;
  }
  const modalLineId = preserveModal ? state.compositionModalLineId : null;
  const activeView = state.compositionView;
  state.compositionView = { ...activeView, search: "", reviewLens: "all", attention: "all" };
  renderCompositionLegacy();
  state.compositionLineHtml = new Map(
    Array.from(host.querySelectorAll(".line-card[data-line-id]")).map((card) => [String(card.dataset.lineId), card.outerHTML]),
  );
  const execution = host.querySelector(".composition-portal-execution")?.outerHTML || "";
  state.compositionView = activeView;
  const filtered = compositionFilteredLines();
  if (resetChunk) state.compositionView.renderedCount = resetQueueRenderCount(filtered.length);
  if (!filtered.length) {
    if (!state.lines.length) {
      host.innerHTML = `${execution}<div class="section-card empty-state">No composition lines returned for this product.</div>`;
      return;
    }
    host.innerHTML = `${execution}<div class="section-card empty-state"><p>No ingredient lines match the current composition filters.</p><button type="button" class="icon-btn with-label ea-btn ea-btn--quiet" id="btnClearCompositionFilters">Clear filters</button></div>`;
    if (modalLineId) refreshCompositionLineModal(modalLineId);
    return;
  }
  if (!state.compositionView.renderedCount) {
    state.compositionView.renderedCount = resetQueueRenderCount(filtered.length);
  }
  const shown = filtered.slice(0, state.compositionView.renderedCount);
  host.innerHTML = `${execution}<div id="compositionTableScroll" class="composition-table-wrap">
    <table class="data-table composition-table" aria-label="Composition ingredients">
      <thead><tr><th>Line</th><th>Ingredient</th><th class="composition-col-botanical">Botanical name</th><th class="composition-col-part">Part used</th><th class="composition-col-quantity">Quantity</th><th class="composition-col-mapping">Mapping</th><th>Review</th><th>Attention</th></tr></thead>
      <tbody id="compositionTableBody">${shown.map((row) => compositionTableRowHtml(row)).join("")}</tbody>
    </table>
  </div>`;
  const tableScroll = $("compositionTableScroll");
  if (tableScroll) {
    state.compositionView.scrollTop = resetChunk ? 0 : priorTableScroll;
    tableScroll.scrollTop = state.compositionView.scrollTop;
  }
  applyCompositionRowRoving();
  if (modalLineId) refreshCompositionLineModal(modalLineId);
  requestAnimationFrame(fillCompositionCards);
}

/** A tall or wide screen may not scroll after one step, so keep adding until it does (or all lines are shown). */
function fillCompositionCards() {
  const scroll = $("compositionTableScroll");
  if (!scroll || !scroll.clientHeight || scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight > 240) return;
  appendCompositionChunk();
}

function appendCompositionChunk() {
  const filtered = compositionFilteredLines();
  const next = nextQueueRenderCount(state.compositionView.renderedCount, filtered.length);
  if (next === state.compositionView.renderedCount) return false;
  state.compositionView.renderedCount = next;
  renderComposition();
  return true;
}

function dictionaryStatusLabel(status) {
  const value = String(status || "").toUpperCase();
  if (value === "VERIFIED") return "Approved";
  if (value === "DRAFT") return "Suggested";
  return "Mapping required";
}

const countText = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

function usageText(row) {
  return `${countText(Number(row?.line_count || 0), "line")} in ${countText(Number(row?.product_count || 0), "product")}`;
}

/** One status per book: ready, a saved match waiting to be confirmed, or still to be matched. */
function dictionaryStanding(row) {
  if (row?.reference_ready === true) return { tone: "info", label: "Ready" };
  const drafted = [row?.alias_mapping_status, row?.portal_mapping_status].some((value) => String(value || "").toUpperCase() === "DRAFT");
  return drafted ? { tone: "warning", label: "To verify" } : { tone: "neutral", label: "Needs match" };
}

function referenceWorkOptionHtml(selectedId) {
  const selected = String(selectedId ?? "");
  return `<option value="">Choose a book</option>${state.referenceWorkOptions.map((option) => {
    const id = option.controlled_term_id;
    return `<option value="${escapeHtml(id)}"${String(id) === selected ? " selected" : ""}>${escapeHtml(option.label)}${option.code ? ` / ${escapeHtml(option.code)}` : ""}</option>`;
  }).join("")}`;
}

function dictionaryRows() {
  const portal = state.referenceDictionary.portalFilter;
  return filterReferenceDictionary(state.referenceDictionary.rows, state.referenceDictionary).filter((row) => !portal || String(row.portal_label || "").trim() === portal);
}

let referenceDictionaryFilterMenuOpen = false;

function closeReferenceDictionaryFilterMenu({ restoreFocus = false } = {}) {
  const panel = $("referenceDictionaryFilterMenu");
  const trigger = $("referenceDictionaryFilterBtn");
  if (panel) panel.hidden = true;
  if (trigger) trigger.setAttribute("aria-expanded", "false");
  referenceDictionaryFilterMenuOpen = false;
  if (restoreFocus) trigger?.focus();
}

/** The same drawer as Licensed Products: a pop-over beside the button, the whole page on a phone. */
function openReferenceDictionaryFilterMenu() {
  closeWorkerMenu();
  const panel = $("referenceDictionaryFilterMenu");
  const trigger = $("referenceDictionaryFilterBtn");
  if (!panel || !trigger) return;
  const portal = panel.querySelector('[data-reference-filter="portalFilter"]');
  if (portal) {
    const books = [...new Set(state.referenceDictionary.rows.map((row) => String(row.portal_label || "").trim()).filter(Boolean))].sort();
    portal.innerHTML = `<option value="">Any</option>${books.map((book) => `<option value="${escapeHtml(book)}">${escapeHtml(book)}</option>`).join("")}`;
  }
  panel.querySelectorAll("[data-reference-filter]").forEach((field) => {
    field.value = state.referenceDictionary[field.dataset.referenceFilter];
  });
  panel.hidden = false;
  panel.classList.toggle("is-sheet", window.matchMedia("(max-width: 640px)").matches);
  trigger.setAttribute("aria-expanded", "true");
  referenceDictionaryFilterMenuOpen = true;
  panel.querySelector("select")?.focus({ preventScroll: true });
}

function toggleReferenceDictionaryFilterMenu() {
  if (referenceDictionaryFilterMenuOpen) closeReferenceDictionaryFilterMenu({ restoreFocus: true });
  else openReferenceDictionaryFilterMenu();
}

const REFERENCE_FILTER_DEFAULTS = Object.freeze({ statusFilter: "all", portalFilter: "" });
const REFERENCE_STATUS_LABELS = Object.freeze({ "mapping-required": "Needs match", suggested: "To verify", ready: "Ready" });

function setReferenceDictionaryFilter(key, value) {
  if (!(key in REFERENCE_FILTER_DEFAULTS)) return;
  state.referenceDictionary[key] = value;
  renderReferenceDictionary();
}

function clearReferenceDictionaryFilter(key = "") {
  for (const name of key ? [key] : Object.keys(REFERENCE_FILTER_DEFAULTS)) {
    state.referenceDictionary[name] = REFERENCE_FILTER_DEFAULTS[name];
    const field = $("referenceDictionaryFilterMenu")?.querySelector(`[data-reference-filter="${name}"]`);
    if (field) field.value = REFERENCE_FILTER_DEFAULTS[name];
  }
  renderReferenceDictionary();
}

/** Count on the filter button and a removable chip per filter in use. */
function paintReferenceDictionaryFilters() {
  const { statusFilter, portalFilter } = state.referenceDictionary;
  const chips = [];
  if (statusFilter !== "all") chips.push(["statusFilter", `Status: ${REFERENCE_STATUS_LABELS[statusFilter] || statusFilter}`]);
  if (portalFilter) chips.push(["portalFilter", `Portal book: ${portalFilter}`]);
  const count = $("referenceDictionaryFilterCount");
  if (count) {
    count.textContent = String(chips.length);
    count.hidden = !chips.length;
  }
  const host = $("referenceDictionaryChips");
  if (host) host.innerHTML = chips.map(([key, label]) => `<button type="button" class="eap-chip" data-reference-chip="${key}" aria-label="Remove filter: ${escapeHtml(label)}">${escapeHtml(label)} <span aria-hidden="true">\u2715</span></button>`).join("") + (chips.length ? '<button type="button" class="eap-link" data-reference-chip="">Clear all</button>' : "");
}

function renderReferenceDictionary() {
  const rows = dictionaryRows();
  const allRows = state.referenceDictionary.rows;
  paintReferenceDictionaryFilters();

  const status = $("referenceDictionaryStatus");
  if (status) {
    status.textContent = state.referenceDictionary.loading
      ? "Loading..."
      : state.referenceDictionary.error || `${rows.length} of ${allRows.length}`;
    status.classList.toggle("is-failed", Boolean(state.referenceDictionary.error));
  }

  const sourceHost = $("sourceReferenceDictionaryRows");
  // Same markup and classes as the Licensed Products table, so both read and fold into cards alike.
  if (sourceHost) sourceHost.innerHTML = rows.length ? rows.map((row) => {
    const standing = dictionaryStanding(row);
    const number = allRows.indexOf(row) + 1;
    return `<tr class="eap-row reference-dictionary-row" data-reference-source="${escapeHtml(row.source_reference_text)}" data-tone="${standing.tone}">
      <td class="eap-col-id" data-label="No."><span class="eap-id">${number}</span></td>
      <th scope="row" data-label="Product"><button type="button" class="eap-product-link"><span class="eap-product-name">${escapeHtml(row.source_reference_text)}</span></button></th>
      <td data-label="Status">${pill(standing.label, standing.tone)}</td>
      <td data-label="Portal book">${escapeHtml(row.portal_label || "-")}</td>
      <td data-label="Used in" title="${escapeHtml(usageText(row))}">${escapeHtml(countText(Number(row?.product_count || 0), "product"))}</td>
    </tr>`;
  }).join("") : `<tr><td colspan="5" class="empty-state">No books match.</td></tr>`;
  applyPermissionUi();
}

async function loadReferenceDictionary({ force = false } = {}) {
  if (state.referenceDictionary.loading || (state.referenceDictionary.loaded && !force)) return;
  state.referenceDictionary.loading = true;
  state.referenceDictionary.error = null;
  renderReferenceDictionary();
  try {
    state.referenceDictionary.rows = await fetchReferenceDictionary();
    state.referenceDictionary.loaded = true;
  } catch (error) {
    state.referenceDictionary.error = error.message || "Reference Dictionary could not be loaded.";
    throw error;
  } finally {
    state.referenceDictionary.loading = false;
    renderReferenceDictionary();
  }
}

/** Leaving an open product for a rail tab keeps the usual unsaved-changes question. */
async function closeProductForRail(returnFocus) {
  if (!isProductMode()) return true;
  if (!(await confirmLeaveDirty(returnFocus))) return false;
  await flushAllLineAutosaves();
  await flushDetailsAutosave();
  await flushClassificationAutosave();
  await flushActionsAutosave();
  state.selectedProductId = null;
  programme?.onProductClosed();
  return true;
}

let diseaseTab = null;
let productListTab = null;

function railInfo(id, title, text) {
  const info = $(id);
  if (info && !info.firstChild) info.innerHTML = docInfo(title, text);
}

async function openRailList(surface) {
  if (!(await closeProductForRail(surface === "disease-map" ? "eaNav-diseases" : "eaNav-productlist"))) return;
  setAppMode(surface);
  if (surface === "disease-map") {
    railInfo("diseaseMapInfo", "Diseases and actions", "Each disease or condition has one specific action. The action gives its condition group, body system and portal heading. Choosing diseases on a product fills its Pharmacological action from here.");
    diseaseTab ||= createDiseaseTab({ client: supabase, loadMap: refreshDiseaseMap, headingOptions: portalActionOptions, canEdit: canWrite });
    await diseaseTab.open();
  } else {
    railInfo("productListInfo", "Product List", "Classical and Proprietary products in the product master that are not yet in the e-Aushadhi list.");
    productListTab ||= createProductListTab({
      client: supabase,
      canEdit: canWrite,
      confirm: (text) => confirmDialog({ title: "Add product", bodyHtml: `<p>${escapeHtml(text)}</p>`, confirmLabel: "Add" }),
      notify: (message, kind) => showToast(message, kind),
    });
    await productListTab.open();
  }
}

async function portalActionOptions() {
  if (!state.catalogs.pharmacologicalActionOptions?.length) state.catalogs.pharmacologicalActionOptions = await fetchPharmacologicalActionOptions();
  return state.catalogs.pharmacologicalActionOptions;
}

async function refreshDiseaseMap() {
  state.diseaseMap = await loadDiseaseMap(supabase);
  state.indicationTerms = null;
  return state.diseaseMap;
}

let diseaseMapLoading = false;
async function loadProductDiseaseMap() {
  if (state.diseaseMap || diseaseMapLoading) return;
  diseaseMapLoading = true;
  try {
    state.diseaseMap = await loadDiseaseMap(supabase);
    if (isProductMode() && state.tab === "details") renderActions();
  } catch (err) {
    console.error("[eaushadhi] disease mapping unavailable", err);
  } finally {
    diseaseMapLoading = false;
  }
}

function mappedActions() {
  if (!state.diseaseMap || !state.detailsDraft) return null;
  return deriveActions(state.detailsDraft.diseasesConditions, state.diseaseMap);
}

/** What the card shows and Approve sends: the approved set once approved, otherwise what the diseases lead to. */
function actionsShown() {
  const mapped = isVerifiedStatus(state.actionsReviewStatus) ? null : mappedActions();
  return mapped ? mapped.actions : state.actionsDraft;
}

const sameActions = (a, b) => a.map(exactKey).sort().join("|") === b.map(exactKey).sort().join("|");

/** After the diseases are saved, the stored actions follow them. */
async function syncActionsFromDiseases() {
  const mapped = mappedActions();
  if (!mapped || isVerifiedStatus(state.actionsReviewStatus) || sameActions(mapped.actions, state.actionsBaseline)) return;
  state.actionsDraft = mapped.actions;
  try {
    await persistActions(false);
  } catch (err) {
    // until the database allows an empty list, the old stored set stays and the card shows none
    if (mapped.actions.length || !/at least one/i.test(err?.message || "")) throw err;
    state.actionsSaveStatus = "idle";
  }
  renderActions();
}

/** A new or unmapped disease is added and mapped in the pop-up, then chosen on the product. */
async function addOrMapDisease(typed) {
  const row = (state.diseaseMap || []).find((r) => exactKey(r.name) === exactKey(typed)) || null;
  const saved = await openDiseaseDialog({ client: supabase, row, name: typed, actions: await loadActionList(supabase) });
  if (!saved) return;
  await refreshDiseaseMap();
  const box = $("fldDiseases");
  const chosen = safeText(box?.value).split(/[,;]+/).map((t) => t.trim()).filter(Boolean);
  if (box && !box.readOnly && !box.disabled && !chosen.some((t) => exactKey(t) === exactKey(saved))) {
    box.value = [...chosen, saved].join(", ");
    box.dispatchEvent(new Event("input", { bubbles: true }));
  }
  renderDetails();
  await syncActionsFromDiseases();
}

async function openReferenceDictionary() {
  if (!(await closeProductForRail("eaNav-terminology"))) return;
  setAppMode("reference-dictionary");
  const info = $("referenceDictionaryInfo");
  if (info && !info.firstChild) info.innerHTML = docInfo("Reference Books", "Each book name, as it is written in your records, is matched to a book, and that book to the portal's list. A match is saved first and then confirmed. One match covers every line and product that uses it.");
  renderReferenceDictionary();
  await loadReferenceDictionary({ force: true });
  $("referenceDictionarySearch")?.focus();
}

function requirePositiveReferenceSelection(root, selector, feedbackSelector, message) {
  const select = root.querySelector(selector);
  const feedback = root.querySelector(feedbackSelector);
  const selectedId = positiveReferenceSelectionId(select?.value);
  const valid = selectedId !== null;
  select?.setAttribute("aria-invalid", valid ? "false" : "true");
  if (feedback) feedback.hidden = valid;
  if (!valid) {
    select?.focus();
    throw new Error(message);
  }
  return selectedId;
}

function bindRequiredReferenceSelection(dialog, selector, feedbackSelector, buttonSelector) {
  const select = dialog.querySelector(selector);
  const confirm = dialog.querySelector(buttonSelector);
  const feedback = dialog.querySelector(feedbackSelector);
  // The warning waits until the user has touched the box; until then the button is simply off.
  const sync = (touched = false) => {
    const selectedId = positiveReferenceSelectionId(select?.value);
    const valid = selectedId !== null;
    if (confirm) confirm.disabled = !valid || !canWrite();
    select?.setAttribute("aria-invalid", valid || !touched ? "false" : "true");
    if (feedback) feedback.hidden = valid || !touched;
  };
  select?.addEventListener("change", () => sync(true));
  sync();
}

async function ensureReferenceWorkOptions() {
  if (state.referenceWorkOptionsLoaded) return;
  state.referenceWorkOptions = await fetchReferenceWorkOptions();
  state.referenceWorkOptionsLoaded = true;
}

function portalOptionText(row) {
  return row.portal_label && row.portal_external_id ? `${row.portal_label} / ${row.portal_external_id}` : "Not selected";
}

let referenceReviewSource = null;
let referenceReviewTrigger = null;
let referenceReviewSelectedCanonicalId = null;

function currentReferenceReviewRow() {
  return state.referenceDictionary.rows.find((row) => row.source_reference_text === referenceReviewSource) || null;
}

const referenceStep = (id, number, title, body) => `<section class="reference-review-section" aria-labelledby="${id}">
    <h3 id="${id}" tabindex="-1">${number}. ${title}</h3>${body}
  </section>`;

const referenceButton = (attrs, icon, label, primary = false, type = "button") =>
  `<button type="${type}" class="icon-btn with-label reference-btn${primary ? " primary" : ""}" aria-label="${label}" title="${label}" ${attrs}>${lineIcon(LINK_ICONS[icon])}<span class="ea-btn-label">${label}</span></button>`;

const referenceDone = (name) => `<p class="reference-done"><span aria-hidden="true">\u2713</span> ${escapeHtml(name)}</p>`;

function sourceReferenceSectionHtml(row) {
  const status = String(row.alias_mapping_status || "").toUpperCase();
  const step = (body) => referenceStep("referenceSourceSectionTitle", 1, "Which book is this?", body);
  if (status === "VERIFIED") return step(referenceDone(row.canonical_label || "Not matched"));
  const draft = status === "DRAFT";
  // Nothing is chosen for the user: the box stays empty until they pick (or have just added) a book.
  const selectedId = draft ? row.canonical_term_id : referenceReviewSelectedCanonicalId || null;
  const action = draft ? "Confirm match" : "Save match";
  const actionAttr = draft ? "data-reference-source-verify" : "data-reference-source-draft";
  return step(`${draft ? '<p class="reference-mapping-helper">Saved, not yet confirmed.</p>' : ""}
    <label class="visually-hidden" for="referenceCanonicalOption">Book</label>
    <select id="referenceCanonicalOption" class="sasv-control" required aria-describedby="referenceCanonicalRequired" data-edit-action="true">${referenceWorkOptionHtml(selectedId)}</select>
    <p id="referenceCanonicalRequired" class="disabled-reason" hidden>Choose a book first.</p>
    ${draft ? "" : `<details class="reference-work-create" hidden><summary>Not listed? Add a new book</summary><div><input id="newReferenceWorkLabel" class="sasv-control" type="text" aria-label="New book name" placeholder="Book name" data-edit-action="true" />${referenceButton('data-reference-work-create data-edit-action="true"', "add", "Add book")}</div></details>`}
    <div class="reference-section-actions">${referenceButton(`${actionAttr} data-edit-action="true"`, "yes", action, true)}</div>`);
}

function portalReferenceSectionHtml(row) {
  const step = (body) => referenceStep("referencePortalSectionTitle", 2, "Match it to the portal's book", body);
  if (!positiveReferenceSelectionId(row.canonical_term_id)) return step('<p class="reference-mapping-helper">Opens after step 1.</p>');
  const status = String(row.portal_mapping_status || "").toUpperCase();
  if (status === "VERIFIED") return step(referenceDone(portalOptionText(row)));
  const draft = status === "DRAFT";
  const action = draft ? "Confirm match" : "Save match";
  const actionAttr = draft ? "data-reference-portal-verify" : "data-reference-portal-draft";
  return step(`<p class="reference-mapping-helper">${draft ? "Saved, not yet confirmed. " : ""}Applies to every spelling of ${escapeHtml(row.canonical_label)}.</p>
    <label class="visually-hidden" for="referencePortalOption">Portal book</label>
    <select id="referencePortalOption" class="sasv-control" required aria-describedby="referencePortalRequired" data-edit-action="true">${optionHtml(state.catalogs.portalOptions.REFERENCE, draft ? row.portal_option_id : null)}</select>
    <p id="referencePortalRequired" class="disabled-reason" hidden>Choose the portal's book first.</p>
    <div class="reference-section-actions">${referenceButton(`${actionAttr} data-edit-action="true"`, "yes", action, true)}</div>`);
}

function syncReferenceReviewSelection(dialog, selectSelector, feedbackSelector, buttonSelector) {
  bindRequiredReferenceSelection(dialog, selectSelector, feedbackSelector, buttonSelector);
}

function renderReferenceReviewDialog(row, { focusSection = null } = {}) {
  const dialog = $("referenceReviewDialog");
  const body = dialog?.querySelector("[data-reference-review-body]");
  if (!dialog || !body || !row) return;
  body.innerHTML = `<p class="reference-review-identity">${escapeHtml(usageText(row))}</p>${sourceReferenceSectionHtml(row)}${portalReferenceSectionHtml(row)}`;
  const title = $("referenceReviewTitle");
  if (title) title.textContent = row.source_reference_text;
  if (dialog.querySelector("[data-reference-source-draft]")) syncReferenceReviewSelection(dialog, "#referenceCanonicalOption", "#referenceCanonicalRequired", "[data-reference-source-draft]");
  if (dialog.querySelector("[data-reference-source-verify]")) syncReferenceReviewSelection(dialog, "#referenceCanonicalOption", "#referenceCanonicalRequired", "[data-reference-source-verify]");
  if (dialog.querySelector("[data-reference-portal-draft]")) syncReferenceReviewSelection(dialog, "#referencePortalOption", "#referencePortalRequired", "[data-reference-portal-draft]");
  if (dialog.querySelector("[data-reference-portal-verify]")) syncReferenceReviewSelection(dialog, "#referencePortalOption", "#referencePortalRequired", "[data-reference-portal-verify]");
  applyPermissionUi();
  enhanceReferenceSelects(dialog);
  if (focusSection) requestAnimationFrame(() => dialog.querySelector(focusSection)?.focus());
}

/** One type-to-search box per step; a book that is not in the list is added from the same box. */
function enhanceReferenceSelects(dialog) {
  const book = dialog.querySelector("#referenceCanonicalOption");
  const create = dialog.querySelector("[data-reference-work-create]");
  if (book) searchableSelect(book, create && !create.disabled ? {
    createLabel: (name) => `Add "${name}" as a new book`,
    onCreate: (name) => {
      dialog.querySelector("#newReferenceWorkLabel").value = name;
      create.click();
    },
  } : {});
  const portal = dialog.querySelector("#referencePortalOption");
  if (portal) searchableSelect(portal);
}

function closeReferenceReviewDialog() {
  const dialog = $("referenceReviewDialog");
  if (dialog?.open) dialog.close();
}

async function refreshReferenceReviewAfterMutation({ focusSection, message }) {
  await loadReferenceDictionary({ force: true });
  const freshRow = currentReferenceReviewRow();
  if (!freshRow) {
    closeReferenceReviewDialog();
    showToast("Reference Dictionary reloaded; the selected source row is no longer available.", "info");
    return;
  }
  referenceReviewSelectedCanonicalId = null;
  renderReferenceReviewDialog(freshRow, { focusSection });
  showToast(message, "success");
}

async function runReferenceReviewMutation(button, mutation, refreshOptions) {
  if (!canWrite() || button?.disabled) return;
  if (button) button.disabled = true;
  try {
    await mutation();
    await refreshReferenceReviewAfterMutation(refreshOptions);
  } catch (error) {
    if (button) button.disabled = false;
    toastError(error);
  }
}

async function handleReferenceReviewAction(event) {
  const dialog = $("referenceReviewDialog");
  const row = currentReferenceReviewRow();
  const button = event.target.closest("button");
  if (!dialog || !row || !button) return;
  if (button.matches("[data-reference-source-draft]")) {
    const termId = requirePositiveReferenceSelection(dialog, "#referenceCanonicalOption", "#referenceCanonicalRequired", "Choose a book first.");
    await runReferenceReviewMutation(button, () => createReferenceAliasDraft(row.source_reference_text, termId), { focusSection: "#referenceSourceSectionTitle", message: "Saved. Confirm it to finish step 1." });
  } else if (button.matches("[data-reference-source-verify]")) {
    const termId = requirePositiveReferenceSelection(dialog, "#referenceCanonicalOption", "#referenceCanonicalRequired", "Choose a book first.");
    await runReferenceReviewMutation(button, () => verifyReferenceAlias(row.alias_mapping_id, row.alias_mapping_status, termId), { focusSection: "#referenceSourceSectionTitle", message: "Book confirmed." });
  } else if (button.matches("[data-reference-work-create]")) {
    const input = dialog.querySelector("#newReferenceWorkLabel");
    const label = String(input?.value || "").trim();
    if (!label) { input?.focus(); return; }
    if (!canWrite() || button.disabled) return;
    button.disabled = true;
    try {
      const created = await createReferenceWork(label);
      state.referenceWorkOptions = await fetchReferenceWorkOptions();
      state.referenceWorkOptionsLoaded = true;
      referenceReviewSelectedCanonicalId = created?.controlled_term_id || null;
      await loadReferenceDictionary({ force: true });
      const freshRow = currentReferenceReviewRow();
      if (!freshRow) {
        closeReferenceReviewDialog();
        showToast("Reference Dictionary reloaded; the selected source row is no longer available.", "info");
        return;
      }
      renderReferenceReviewDialog(freshRow, { focusSection: "#referenceSourceSectionTitle" });
      showToast("Canonical Reference Work created. Create the source mapping draft separately.", "success");
    } catch (error) {
      button.disabled = false;
      toastError(error);
    }
  } else if (button.matches("[data-reference-portal-draft]")) {
    const optionId = requirePositiveReferenceSelection(dialog, "#referencePortalOption", "#referencePortalRequired", "Select an e-Aushadhi Reference option before creating the draft.");
    await runReferenceReviewMutation(button, () => createReferencePortalMappingDraft(row.canonical_term_id, optionId), { focusSection: "#referencePortalSectionTitle", message: "Saved. Confirm it to finish step 2." });
  } else if (button.matches("[data-reference-portal-verify]")) {
    const optionId = requirePositiveReferenceSelection(dialog, "#referencePortalOption", "#referencePortalRequired", "Select an e-Aushadhi Reference option before verifying.");
    await runReferenceReviewMutation(button, () => verifyReferenceMapping({ mappingId: row.portal_mapping_id, expectedStatus: row.portal_mapping_status, portalOptionId: optionId }), { focusSection: "#referencePortalSectionTitle", message: "Portal book confirmed." });
  }
}

async function openReferenceReview(row, trigger) {
  referenceReviewSource = row.source_reference_text;
  referenceReviewTrigger = trigger;
  referenceReviewSelectedCanonicalId = null;
  await ensureReferenceWorkOptions();
  const dialog = document.createElement("dialog");
  dialog.id = "referenceReviewDialog";
  dialog.className = "sasv-modal reference-dictionary-modal";
  dialog.innerHTML = `<form method="dialog" class="modal-card reference-dictionary-modal-card" novalidate>
    <header class="reference-review-head"><h2 id="referenceReviewTitle" tabindex="-1"></h2><button type="submit" class="eap-icon-btn" value="cancel" title="Close" aria-label="Close">&#10005;</button></header>
    <div data-reference-review-body></div>
    <div class="modal-actions">${referenceButton("", "cancel", "Cancel", false, "submit")}</div>
  </form>`;
  dialog.setAttribute("aria-labelledby", "referenceReviewTitle");
  dialog.addEventListener("click", (event) => void handleReferenceReviewAction(event).catch(toastError));
  dialog.addEventListener("close", () => {
    dialog.remove();
    const refreshedTrigger = document.querySelector(`[data-reference-source="${CSS.escape(referenceReviewSource)}"]`);
    (refreshedTrigger?.querySelector("button") || referenceReviewTrigger)?.focus?.();
    referenceReviewSource = null;
    referenceReviewTrigger = null;
    referenceReviewSelectedCanonicalId = null;
  }, { once: true });
  document.body.append(dialog);
  renderReferenceReviewDialog(row);
  dialog.showModal();
  $("referenceReviewTitle")?.focus();
}

function modalFocusables(dialogId) {
  const root = $(dialogId);
  if (!root) return [];
  return Array.from(
    root.querySelectorAll(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((el) => !el.hidden && el.offsetParent !== null);
}

function trapModalTab(event, dialogId) {
  if (event.key !== "Tab") return;
  const items = modalFocusables(dialogId);
  if (!items.length) return;
  const first = items[0];
  const last = items[items.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

function sourceCorrectChanges() {
  return workingSourceChanges(state.sourceCorrect.before, state.sourceCorrect.draft);
}

function syncSourceCorrectConfirm() {
  const btn = $("sourceCorrectConfirm");
  if (!btn) return;
  const draft = state.sourceCorrect.draft || {};
  const ok = canSubmitWorkingSourceCorrection({
    ingredientName: draft.raw_ingredient_name,
    correctionReason: draft.correction_reason,
    numericQuantity: draft.raw_quantity_value,
    hasChanges: sourceCorrectChanges().length > 0,
  });
  btn.disabled = !ok || !canWrite() || state.busy;
  btn.dataset.forceDisabled = ok ? "false" : "true";
}

function renderSourceCorrectPreview() {
  const changes = sourceCorrectChanges();
  if (!changes.length) {
    return `<p id="srcCorrectPreviewHost" class="muted-note">No working-source fields have changed yet.</p>`;
  }
  return `<section id="srcCorrectPreviewHost" class="ea-source-preview" aria-labelledby="srcCorrectPreviewTitle">
    <h3 id="srcCorrectPreviewTitle">Changes to apply</h3>
    <div class="ea-change-list">
    ${changes
      .map(
        (change) => `<div class="ea-change-item">
          <p class="ea-change-field">${escapeHtml(change.label)}</p>
          <dl>
            <div class="ea-change-pair">
              <dt>Before</dt>
              <dd>${escapeHtml(change.before)}</dd>
            </div>
            <div class="ea-change-pair">
              <dt>After</dt>
              <dd class="is-after">${escapeHtml(change.after)}</dd>
            </div>
          </dl>
        </div>`,
      )
      .join("")}
    </div>
  </section>`;
}

function renderSourceCorrectBody() {
  const host = $("sourceCorrectBody");
  const draft = state.sourceCorrect.draft;
  if (!host || !draft) return;
  // some lines hold the quantity only as text ("2.941 mL"); show its number without counting it as a change
  const numericDisplay =
    draft.raw_quantity_value == null || draft.raw_quantity_value === ""
      ? String(draft.raw_quantity_text || "").match(/^\s*(\d+(?:\.\d+)?)/)?.[1] || ""
      : String(draft.raw_quantity_value);
  const star = '<span class="ea-req" aria-hidden="true">*</span>';
  const attr = (value) => escapeHtml(value == null ? "" : value);
  host.innerHTML = `
    <div class="ea-line-form">
      <div class="form-field ea-span-2"><label for="srcCorrectIngredient">Ingredient name ${star}</label><input id="srcCorrectIngredient" class="sasv-control" type="text" autocomplete="off" data-edit-action="true" value="${attr(draft.raw_ingredient_name)}" required /></div>
      <div class="form-field ea-span-2"><label for="srcCorrectScientific">Scientific name</label><input id="srcCorrectScientific" class="sasv-control" type="text" data-edit-action="true" value="${attr(draft.raw_scientific_name)}" /></div>
      <div class="form-field ea-span-2"><label for="srcCorrectPart">Part used</label><select id="srcCorrectPart" class="sasv-control" data-edit-action="true"></select></div>
      <div class="form-field"><label for="srcCorrectQtyNum">Quantity</label><input id="srcCorrectQtyNum" class="sasv-control" type="text" inputmode="decimal" data-edit-action="true" value="${attr(numericDisplay)}" /></div>
      <div class="form-field"><label for="srcCorrectUnit">UoM</label><select id="srcCorrectUnit" class="sasv-control" data-edit-action="true"></select></div>
      <div class="form-field ea-span-2"><label for="srcCorrectReason">Correction reason ${star}</label><textarea id="srcCorrectReason" class="sasv-control" rows="3" data-edit-action="true" required>${attr(draft.correction_reason || "")}</textarea></div>
      <input id="srcCorrectQtyText" type="hidden" value="${attr(draft.raw_quantity_text)}" />
    </div>
    ${renderSourceCorrectPreview()}`;
  enhanceSourceCorrectForm(draft);
  syncSourceCorrectConfirm();
  applyPermissionUi();
}

const DEFAULT_CORRECTION_REASON = "Corrected after checking against the licensed record.";

/** Part and UoM choices, and ingredient suggestions that bring the scientific name with them. */
function enhanceSourceCorrectForm(draft) {
  const part = $("srcCorrectPart");
  const unit = $("srcCorrectUnit");
  const name = $("srcCorrectIngredient");
  if (!part || !unit || !name) return;
  let catalog = emptyLookup();
  let chosen = null;
  const names = [];
  const withCurrent = (values, current) => (current && !values.includes(current) ? [current, ...values] : values);
  const fillLists = () => {
    const { item } = resolveIngredient(catalog.entries, name.value, chosen);
    const currentPart = safeText(state.sourceCorrect.draft?.raw_part_used);
    const currentUnit = safeText(state.sourceCorrect.draft?.raw_unit_text);
    fillLineSelect(part, withCurrent(item?.parts.length ? item.parts : catalog.parts, currentPart), currentPart, "Choose");
    const same = UNIT_CHOICES.find((code) => code.toLowerCase() === currentUnit.toLowerCase());
    fillLineSelect(unit, same ? UNIT_CHOICES : withCurrent(UNIT_CHOICES, currentUnit), same || currentUnit, "Choose");
  };
  fillLists();
  searchableSelect(part);
  searchableSelect(unit);
  void loadUnitChoices().then(() => { if (unit.isConnected) fillLists(); });
  void loadIngredientLookup().then((loaded) => {
    if (!name.isConnected) return;
    catalog = loaded;
    names.push(...catalog.entries);
    fillLists();
  });
  name.addEventListener("input", () => {
    const { item } = resolveIngredient(catalog.entries, name.value, chosen);
    if (item?.scientific_name) {
      $("srcCorrectScientific").value = item.scientific_name;
      patchSourceCorrectDraft("raw_scientific_name", item.scientific_name);
    }
    fillLists();
  });
  // added after the dialog has taken focus, so it opens without a list showing
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (name.isConnected) suggestInput(name, names, (entry) => { chosen = entry; });
  }));
}

/** Small form dialog used to add or remove a composition line. Server refusals are shown inside it. */
function openLineDialog({ title, bodyHtml, okLabel, trigger, onSubmit }) {
  if ($("lineEditBackdrop")) return;
  const backdrop = document.createElement("div");
  backdrop.id = "lineEditBackdrop";
  backdrop.className = "sasv-modal-backdrop ea-source-resolve";
  backdrop.innerHTML = `
    <form id="lineEditDialog" class="sasv-modal" role="dialog" aria-modal="true" aria-labelledby="lineEditTitle" novalidate>
      <div class="sasv-modal__header">
        <h2 id="lineEditTitle" class="sasv-modal__title">${escapeHtml(title)}</h2>
        <button type="button" class="sasv-modal__close" data-line-dialog-cancel aria-label="Cancel">&times;</button>
      </div>
      <div class="sasv-modal__body">${bodyHtml}<p id="lineEditError" class="ea-line-error" role="alert" hidden></p></div>
      <div class="sasv-modal__footer">
        <button type="button" class="icon-btn with-label" data-line-dialog-cancel>Cancel</button>
        <button type="submit" id="lineEditConfirm" class="icon-btn with-label primary">${escapeHtml(okLabel)}</button>
      </div>
    </form>`;
  document.body.appendChild(backdrop);
  const form = $("lineEditDialog");
  const close = () => {
    backdrop.remove();
    if (trigger?.isConnected) trigger.focus();
  };
  const showError = (text) => {
    const host = $("lineEditError");
    if (!host) return;
    host.textContent = text;
    host.hidden = !text;
  };
  form.querySelectorAll("[data-line-dialog-cancel]").forEach((el) => el.addEventListener("click", close));
  form.addEventListener("keydown", (event) => {
    event.stopPropagation();
    if (event.key === "Escape") close();
    else trapModalTab(event, "lineEditDialog");
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (state.busy || !canWrite()) return;
    showError("");
    state.busy = true;
    $("lineEditConfirm").disabled = true;
    try {
      await onSubmit({ form, close, showError });
    } catch (err) {
      console.error("[eaushadhi] composition line change failed", err);
      const text = String(err?.original?.message || "").replace(/^[A-Z_]+: /, "");
      if (err instanceof EaushadhiRpcError && err.kind === ERROR_KIND.STALE) {
        await handleStale(err);
        showError("Someone else changed this first. The latest version was reloaded; check it and try again.");
      } else {
        showError(text || userMessageForError(err));
      }
    } finally {
      state.busy = false;
      if ($("lineEditConfirm")) $("lineEditConfirm").disabled = false;
      applyPermissionUi();
    }
  });
  form.querySelector("input, textarea")?.focus();
}

/** The inventory unit master; this short list is used only if it cannot be read. */
let UNIT_CHOICES = ["g", "mg", "mL", "Nos", "%"];
let unitMasterLoaded = false;

async function loadUnitChoices() {
  if (unitMasterLoaded) return;
  try {
    const codes = await fetchInventoryUnitCodes();
    if (codes.length) UNIT_CHOICES = codes;
    unitMasterLoaded = true;
  } catch (err) {
    console.warn("[eaushadhi] unit master unavailable", err);
  }
}
let ingredientLookup = null;

const nameKey = (value) => safeText(value).normalize("NFC").toLowerCase();

const emptyLookup = () => ({ entries: [], parts: [], portal: new Map() });

/** One suggestion per Sanskrit name of an item (else its master name); its other names only help the search. */
function lookupEntries(items) {
  const entries = [];
  for (const item of items) {
    const all = (item.names || []).map((n) => safeText(n.value)).filter(Boolean);
    const sanskrit = (item.names || []).filter((n) => n.type === "SANSKRIT").map((n) => safeText(n.value)).filter(Boolean);
    const master = safeText(item.canonical_name);
    const scientific = safeText(item.scientific_name);
    const labels = new Map((sanskrit.length ? sanskrit : [master]).filter(Boolean).map((label) => [nameKey(label), label]));
    for (const label of labels.values()) {
      entries.push({
        label,
        hint: scientific === label ? "" : scientific,
        search: [...all, master, scientific].join(" | "),
        item: { id: item.ingredient_identity_id, scientific_name: scientific, parts: item.parts || [] },
      });
    }
  }
  return entries.sort((a, b) => a.label.localeCompare(b.label));
}

/** The item a typed or picked name stands for. A name shared by several items needs a pick from the list. */
function resolveIngredient(entries, typed, chosen) {
  const key = nameKey(typed);
  const matches = key ? entries.filter((entry) => nameKey(entry.label) === key) : [];
  const picked = chosen && nameKey(chosen.label) === key ? chosen : null;
  const entry = picked || (matches.length === 1 ? matches[0] : null);
  return { item: entry?.item || null, listed: matches.length > 0, shared: !entry && matches.length > 1 };
}

/** Ingredient suggestions from the item master, else from this product's lines. */
async function loadIngredientLookup() {
  if (ingredientLookup) return ingredientLookup;
  try {
    const found = await fetchIngredientLookup();
    ingredientLookup = {
      entries: lookupEntries(found?.items || []),
      parts: (found?.parts || []).map((p) => p.name),
      portal: new Map((found?.parts || []).map((p) => [p.name, p.portal])),
    };
    return ingredientLookup;
  } catch (err) {
    console.warn("[eaushadhi] item master lookup unavailable; using this product's lines", err);
    const byName = new Map();
    const parts = new Set();
    for (const line of state.lines) {
      const name = safeText(line.raw_ingredient_name);
      const part = safeText(line.raw_part_used);
      if (part) parts.add(part);
      if (!name) continue;
      const entry = byName.get(nameKey(name))
        || { label: name, item: { scientific_name: safeText(line.raw_scientific_name), parts: [] } };
      if (part && !entry.item.parts.includes(part)) entry.item.parts.push(part);
      byName.set(nameKey(name), entry);
    }
    return { entries: [...byName.values()], parts: [...parts].sort(), portal: new Map() };
  }
}

/** The wording most of this product's lines already use. */
function fillLineSelect(select, values, chosen, blank) {
  select.innerHTML = [`<option value="">${blank}</option>`, ...values.map((value) => `<option value="${escapeHtml(value)}">${escapeHtml(value)}</option>`)].join("");
  select.value = chosen && values.includes(chosen) ? chosen : "";
  // the type-to-select box follows its list's enabled state
  select.disabled = true;
  select.disabled = false;
}

function openAddLine(trigger) {
  if (!state.selectedProductId || $("lineEditBackdrop")) return;
  const text = (id, name, label, extra = "", attrs = "") =>
    `<div class="form-field ${extra}"><label for="${id}">${label}</label><input id="${id}" name="${name}" class="sasv-control" type="text" autocomplete="off" ${attrs} /></div>`;
  const select = (id, name, label, note = "", extra = "") =>
    `<div class="form-field ${extra}"><label for="${id}">${label}</label><select id="${id}" name="${name}" class="sasv-control"></select>${note}</div>`;
  let confirmDistinct = false;
  let confirmUnlisted = "";
  let catalog = emptyLookup();
  let chosen = null;
  openLineDialog({
    title: "Add composition line",
    okLabel: "Add line",
    trigger,
    bodyHtml: `<div class="ea-line-form">${text("addIngredient", "ingredientName", 'Ingredient name <span class="ea-req" aria-hidden="true">*</span>', "ea-span-2")}${text("addScientific", "scientificName", "Scientific name", "ea-span-2")}${select("addPart", "partUsed", "Part used", '<p id="addPartNote" class="ea-field-note" aria-live="polite" hidden></p>', "ea-span-2")}${text("addQuantity", "quantityValue", "Quantity", "", 'inputmode="decimal"')}${select("addUom", "unitText", "UoM")}</div>`,
    onSubmit: async ({ form, close, showError }) => {
      const read = (name) => safeText(form.elements[name].value) || null;
      const values = Object.fromEntries(
        ["ingredientName", "scientificName", "partUsed", "unitText"].map((name) => [name, read(name)]),
      );
      values.referenceText = null; // set afterwards with "Set source reference"
      values.quantityText = read("quantityValue");
      values.quantityValue = parseOptionalNumericQuantity(values.quantityText || "");
      if (!values.ingredientName) return showError("Choose the ingredient name.");
      if (values.quantityText && values.quantityValue == null) return showError("Quantity must be a number.");
      const match = resolveIngredient(catalog.entries, values.ingredientName, chosen);
      if (match.shared) return showError("This name belongs to more than one item. Pick the right one from the list.");
      if (!match.listed && confirmUnlisted !== nameKey(values.ingredientName)) {
        confirmUnlisted = nameKey(values.ingredientName);
        return showError("This name is not in the ingredient list. Press Add line again to add it as typed.");
      }
      let result;
      try {
        result = await addCompositionLine({
          productId: state.selectedProductId,
          expectedWorkflowRowVersion: state.queueRow?.workflow_row_version,
          values,
          confirmDistinct,
        });
      } catch (err) {
        if (!String(err?.original?.message || "").startsWith("SAME_INGREDIENT_NEEDS_CONFIRMATION")) throw err;
        confirmDistinct = true;
        $("lineEditConfirm").textContent = "Add as a separate line";
        return showError("Another line already has this ingredient and part with different details. If this is a genuinely separate entry, press the button again.");
      }
      close();
      ingredientLookup = null;
      showToast("Line added. It is Pending until saved for review.", "success");
      await reloadSelected({ preserveDrafts: true, restoreComposition: true });
      if (result?.line_id != null) openCompositionLineModal(String(result.line_id), $("btnAddCompositionLine"));
    },
  });

  const nameInput = $("addIngredient");
  const scientific = $("addScientific");
  const part = $("addPart");
  const uom = $("addUom");
  const quantity = $("addQuantity");
  const names = [];
  const note = $("addPartNote");
  let shownFor = null;
  const showPartNote = () => {
    const match = resolveIngredient(catalog.entries, nameInput.value, chosen);
    const portal = catalog.portal.get(part.value);
    note.textContent = match.shared ? "This name belongs to more than one item. Pick it from the list."
      : match.item && !match.item.parts.length ? "No part recorded for this item yet."
        : portal ? `e-Aushadhi: ${portal}` : "";
    note.hidden = !note.textContent;
  };
  const applyIngredient = () => {
    const { item, shared } = resolveIngredient(catalog.entries, nameInput.value, chosen);
    scientific.value = item ? safeText(item.scientific_name) : "";
    scientific.readOnly = Boolean(item && scientific.value);
    const parts = item ? item.parts : shared ? [] : catalog.parts;
    // a part chosen for the same item stays; a single recorded part fills itself
    const keep = shownFor === item ? part.value : "";
    fillLineSelect(part, parts, keep || (item?.parts.length === 1 ? item.parts[0] : ""), "Choose");
    shownFor = item;
    showPartNote();
  };
  const fillUnits = () => fillLineSelect(uom, UNIT_CHOICES, uom.value, "Choose");
  applyIngredient();
  fillUnits();
  void loadUnitChoices().then(() => { if (uom.isConnected) fillUnits(); });
  searchableSelect(part);
  searchableSelect(uom);
  const nameList = suggestInput(nameInput, names, (entry) => { chosen = entry; });
  nameInput.placeholder = "Type to search";
  nameInput.addEventListener("input", applyIngredient);
  part.addEventListener("change", showPartNote);
  quantity.addEventListener("input", () => {
    quantity.value = quantity.value.replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1");
  });
  // the cursor waits in the name box; the list opens only when the person types or clicks
  nameInput.focus();
  nameList?.close();

  void loadIngredientLookup().then((loaded) => {
    catalog = loaded;
    names.push(...catalog.entries);
    if (!nameInput.isConnected) return;
    applyIngredient();
    if (nameInput.value && document.activeElement === nameInput) nameInput.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function openRemoveLine(lineId, trigger) {
  const row = state.lines.find((item) => idsEqual(item.source_composition_line_id, lineId));
  if (!row) return;
  openLineDialog({
    title: "Remove composition line",
    okLabel: "Remove line",
    trigger,
    bodyHtml: `<p class="ea-callout">Remove <strong>${escapeHtml(displayText(row.raw_ingredient_name))}</strong> from this product's composition? The removal and your reason are recorded.</p>
      <label class="form-field"><span>Reason <span class="ea-req" aria-hidden="true">*</span></span><textarea name="reason" class="sasv-control" rows="3"></textarea></label>`,
    onSubmit: async ({ form, close, showError }) => {
      const reason = safeText(form.elements.reason.value);
      if (reason.length < 3) return showError("Enter a reason of at least 3 characters.");
      await flushDebounced(autosaveTimers, `line:${lineId}`);
      await waitLineIdle(lineId);
      const current = state.lines.find((item) => idsEqual(item.source_composition_line_id, lineId));
      await removeCompositionLine({
        productId: state.selectedProductId,
        lineId,
        expectedRowVersion: current?.row_version,
        reason,
      });
      close();
      state.lineDrafts.delete(optionId(lineId));
      closeCompositionLineModalNow({ restoreFocus: false });
      showToast("Line removed.", "success");
      await reloadSelected({ preserveDrafts: true, restoreComposition: true });
    },
  });
}

function closeSourceCorrect() {
  const trigger = state.sourceCorrect.trigger;
  state.sourceCorrect = {
    open: false,
    lineId: null,
    before: null,
    draft: null,
    trigger: null,
  };
  const backdrop = $("sourceCorrectBackdrop");
  if (backdrop) backdrop.hidden = true;
  if (trigger && typeof trigger.focus === "function") trigger.focus();
}

function openSourceCorrect(lineId, trigger) {
  const row = state.lines.find((item) => idsEqual(item.source_composition_line_id, lineId));
  if (!row) return;
  if (
    !canCorrectWorkingSourceLine({
      reviewStatus: row.review_status,
      approvedFormulationPresent: state.evidence?.approved_formulation_present,
    })
  ) {
    return;
  }
  if (state.sourceResolve.open) closeSourceResolve();
  const draft = { ...workingSourceDraftFromRow(row), correction_reason: DEFAULT_CORRECTION_REASON };
  state.sourceCorrect.trigger = trigger || document.getElementById(`btn-correct-${lineId}`);
  state.sourceCorrect.lineId = lineId;
  state.sourceCorrect.before = { ...draft };
  state.sourceCorrect.draft = draft;
  const backdrop = $("sourceCorrectBackdrop");
  if (backdrop) backdrop.hidden = false;
  state.sourceCorrect.open = true;
  renderSourceCorrectBody();
  $("sourceCorrectDialog")?.focus();
  requestAnimationFrame(() => {
    $("srcCorrectIngredient")?.focus();
  });
}

function updateSourceCorrectPreview() {
  const host = $("srcCorrectPreviewHost");
  if (!host) return;
  const temp = document.createElement("div");
  temp.innerHTML = renderSourceCorrectPreview();
  const next = temp.firstElementChild;
  if (next) host.replaceWith(next);
  syncSourceCorrectConfirm();
  applyPermissionUi();
}

function patchSourceCorrectDraft(field, value) {
  if (!state.sourceCorrect.draft) return;
  state.sourceCorrect.draft = {
    ...state.sourceCorrect.draft,
    [field]: value,
  };
  if (
    field === "raw_quantity_text" ||
    field === "raw_quantity_value" ||
    field === "raw_unit_text"
  ) {
    const beforeText = state.sourceCorrect.draft.raw_quantity_text;
    state.sourceCorrect.draft = syncWorkingSourceQuantityDraft(state.sourceCorrect.draft, field);
    const qtyText = $("srcCorrectQtyText");
    if (qtyText && state.sourceCorrect.draft.raw_quantity_text !== beforeText) {
      qtyText.value = state.sourceCorrect.draft.raw_quantity_text;
    }
  }
  updateSourceCorrectPreview();
}

async function submitSourceCorrect() {
  const draft = state.sourceCorrect.draft;
  const lineId = state.sourceCorrect.lineId;
  if (!draft || !lineId) return;
  const changes = sourceCorrectChanges();
  if (
    !canSubmitWorkingSourceCorrection({
      ingredientName: draft.raw_ingredient_name,
      correctionReason: draft.correction_reason,
      numericQuantity: draft.raw_quantity_value,
      hasChanges: changes.length > 0,
    })
  ) {
    return;
  }
  const numeric = parseOptionalNumericQuantity(draft.raw_quantity_value);
  await runMutation(async () => {
    await correctWorkingSourceLine({
      sourceCompositionLineId: lineId,
      rawIngredientName: safeText(draft.raw_ingredient_name),
      rawScientificName: safeText(draft.raw_scientific_name) || null,
      rawPartUsed: safeText(draft.raw_part_used) || null,
      rawQuantityText: safeText(draft.raw_quantity_text) || null,
      rawQuantityValue: numeric,
      rawUnitText: safeText(draft.raw_unit_text) || null,
      correctionReason: safeText(draft.correction_reason),
    });
    state.resolvedSourceByLine.delete(String(lineId));
    state.lineDrafts.delete(optionId(lineId));
    closeSourceCorrect();
    showToast("Source corrected. The line is back to Pending. Save it for review again.", "success");
    await reloadSelected({
      preserveDrafts: true,
      restoreComposition: true,
      focusLineId: lineId,
      focusControl: "correct",
    });
  });
}

function syncSourceResolveConfirm() {
  const btn = $("sourceResolveConfirm");
  if (!btn) return;
  const ok = canSubmitSourceResolution({
    confirmIdentity: state.sourceResolve.confirmIdentity,
    confirmPartUsed: state.sourceResolve.confirmPartUsed,
  });
  btn.disabled = !ok || !canWrite() || state.busy;
  btn.dataset.forceDisabled = ok ? "false" : "true";
}

function renderSourceResolveBody() {
  const host = $("sourceResolveBody");
  const ctx = state.sourceResolve.context || {};
  const identity =
    displayText(ctx.canonical_scientific_name, "") ||
    displayText(ctx.canonical_ingredient_name, "");
  const partLabel = displayText(ctx.suggested_part_used_label, "");
  const basis = suggestionBasisSummary(ctx.suggestion_basis);
  const hasPart = Boolean(optionId(ctx.suggested_part_used_term_id));
  if (!host) return;
  host.innerHTML = `
    <section class="ea-source-block" aria-labelledby="srcEvidenceTitle">
      <h3 id="srcEvidenceTitle" class="section-title">Source evidence</h3>
      <p class="muted-note">Read-only source values. Canonical values are not substituted here.</p>
      <div class="meta-grid">
        <div class="meta-item"><span class="meta-label">Ingredient</span><span class="meta-value">${escapeHtml(sourceFieldDisplay(ctx.raw_ingredient_name))}</span></div>
        <div class="meta-item"><span class="meta-label">Scientific Name</span><span class="meta-value">${escapeHtml(sourceFieldDisplay(ctx.raw_scientific_name))}</span></div>
        <div class="meta-item"><span class="meta-label">Part Used</span><span class="meta-value">${escapeHtml(sourceFieldDisplay(ctx.raw_part_used))}</span></div>
        <div class="meta-item"><span class="meta-label">Source row</span><span class="meta-value">${escapeHtml(displayText(ctx.source_row_no))}</span></div>
      </div>
    </section>
    <section class="ea-governed-block" aria-labelledby="srcGovernedTitle">
      <h3 id="srcGovernedTitle" class="section-title">Governed canonical proposal</h3>
      <div class="meta-grid">
        <div class="meta-item"><span class="meta-label">Canonical identity</span><span class="meta-value">${escapeHtml(displayText(ctx.canonical_ingredient_name))}</span></div>
        <div class="meta-item"><span class="meta-label">Canonical scientific name</span><span class="meta-value">${escapeHtml(displayText(ctx.canonical_scientific_name))}</span></div>
        <div class="meta-item"><span class="meta-label">Suggested Part Used</span><span class="meta-value">${escapeHtml(hasPart ? partLabel : "No governed part suggestion")}</span></div>
      </div>
      ${basis ? `<p class="muted-note">${escapeHtml(basis)}</p>` : ""}
      ${
        identity
          ? `<label class="ea-confirm-row">
              <input id="srcConfirmIdentity" type="checkbox" data-edit-action="true" ${state.sourceResolve.confirmIdentity ? "checked" : ""} />
              <span>Confirm canonical identity: ${escapeHtml(identity)}</span>
            </label>`
          : `<p class="muted-note">No governed canonical identity is available to confirm.</p>`
      }
      ${
        hasPart
          ? `<label class="ea-confirm-row">
              <input id="srcConfirmPart" type="checkbox" data-edit-action="true" ${state.sourceResolve.confirmPartUsed ? "checked" : ""} />
              <span>Confirm Part Used: ${escapeHtml(partLabel)}</span>
            </label>`
          : `<p class="muted-note">Part Used can remain unresolved until a governed suggestion is available.</p>`
      }
      <div class="form-field">
        <label for="srcResolutionNotes">Resolution notes</label>
        <textarea id="srcResolutionNotes" class="sasv-control" rows="3" data-edit-action="true">${escapeHtml(state.sourceResolve.notes)}</textarea>
      </div>
    </section>`;
  syncSourceResolveConfirm();
  applyPermissionUi();
}

function closeSourceResolve() {
  const trigger = state.sourceResolve.trigger;
  state.sourceResolve = {
    open: false,
    lineId: null,
    context: null,
    confirmIdentity: false,
    confirmPartUsed: false,
    notes: "",
    trigger: null,
  };
  const backdrop = $("sourceResolveBackdrop");
  if (backdrop) backdrop.hidden = true;
  if (trigger && typeof trigger.focus === "function") trigger.focus();
}

async function openSourceResolve(lineId, trigger) {
  if (!lineHasResolvableSourceIssue(state.issues, lineId)) return;
  if (state.sourceCorrect.open) {
    state.sourceCorrect.trigger = null;
    closeSourceCorrect();
  }
  state.sourceResolve.trigger = trigger || document.getElementById(`btn-resolve-${lineId}`);
  state.sourceResolve.lineId = lineId;
  state.sourceResolve.confirmIdentity = false;
  state.sourceResolve.confirmPartUsed = false;
  state.sourceResolve.notes = "";
  const backdrop = $("sourceResolveBackdrop");
  const body = $("sourceResolveBody");
  if (body) body.innerHTML = `<p class="muted-note">Loading governed source context...</p>`;
  if (backdrop) backdrop.hidden = false;
  state.sourceResolve.open = true;
  $("sourceResolveDialog")?.focus();
  try {
    const context = await fetchSourceIssueContext(lineId);
    if (!state.sourceResolve.open || !idsEqual(state.sourceResolve.lineId, lineId)) return;
    state.sourceResolve.context = context;
    renderSourceResolveBody();
    const first = $("srcConfirmIdentity") || $("srcConfirmPart") || $("srcResolutionNotes") || $("sourceResolveCancel");
    first?.focus();
  } catch (err) {
    toastError(err);
    closeSourceResolve();
  }
}

async function submitSourceResolve() {
  const ctx = state.sourceResolve.context || {};
  const confirmIdentity = state.sourceResolve.confirmIdentity === true;
  const confirmPartUsed = state.sourceResolve.confirmPartUsed === true;
  if (!canSubmitSourceResolution({ confirmIdentity, confirmPartUsed })) {
    showToast("Confirm the canonical identity and/or Part Used before saving.", "error");
    return;
  }
  const lineId = state.sourceResolve.lineId;
  await runMutation(async () => {
    await resolveSourceIssue({
      sourceCompositionLineId: lineId,
      expectedResolutionId: ctx.current_resolution_id,
      confirmCurrentIdentity: confirmIdentity,
      partUsedTermId: confirmPartUsed ? ctx.suggested_part_used_term_id : null,
      resolutionNotes: safeText(state.sourceResolve.notes) || null,
    });
    state.resolvedSourceByLine.set(String(lineId), {
      identity: safeText(ctx.canonical_scientific_name) || safeText(ctx.canonical_ingredient_name),
      part: confirmPartUsed ? safeText(ctx.suggested_part_used_label) : "",
    });
    showToast("Source issue resolved using governed canonical evidence.", "success");
    closeSourceResolve();
    await reloadSelected({
      preserveDrafts: true,
      restoreComposition: true,
      focusLineId: lineId,
      focusControl: "resolve",
    });
  });
}

/** Disease by disease: the specific action and the portal heading it leads to. */
function actionDetailsHtml(mapped, locked) {
  if (!mapped?.details.length) return "";
  return `<table class="eap-table eap-table--stack eap-table--products ea-map-table ea-action-table is-readonly" aria-label="Action for each disease">
    <thead><tr><th scope="col">Disease / condition</th><th scope="col">Specific action</th><th scope="col">Portal heading</th></tr></thead>
    <tbody>${mapped.details.map((d) => `<tr class="eap-row" data-tone="${d.action ? "neutral" : "warning"}">
      <th scope="row" data-label="Product"><span class="eap-product-name">${escapeHtml(d.term)}</span></th>
      <td data-label="Specific action">${
        d.action
          ? escapeHtml(d.action)
          : `<span class="ea-fact ea-fact--warn">No action</span>${
              !locked && canWrite() ? ` <button type="button" class="eap-link" data-map-disease="${escapeHtml(d.term)}">Map it</button>` : ""
            }`
      }</td>
      <td data-label="Portal heading">${escapeHtml(d.heading || "-")}</td>
    </tr>`).join("")}</tbody></table>`;
}

/** The portal asks what "Other" stands for. The app cannot fill that box yet, so it offers a copy. */
function specifyHtml(mapped, rows) {
  if (!mapped?.specify.length || !rows.includes("Other")) return "";
  const text = mapped.specify.join(", ");
  return `<div class="action-row"><span>Specify for "Other": <strong>${escapeHtml(text)}</strong></span>
    <button type="button" class="eap-link" data-copy-specify="${escapeHtml(text)}" title="Paste this into the portal's specify box">Copy</button></div>`;
}

function actionDifferenceHtml(mapped) {
  if (!mapped || sameActions(mapped.actions, state.actionsDraft)) return "";
  const stored = state.actionsDraft.map(exactKey);
  const derived = mapped.actions.map(exactKey);
  const added = mapped.actions.filter((a) => !stored.includes(exactKey(a)));
  const removed = state.actionsDraft.filter((a) => !derived.includes(exactKey(a)));
  const parts = [added.length && `New: ${added.join(", ")}.`, removed.length && `No longer: ${removed.join(", ")}.`].filter(Boolean);
  return factHtml(`Differs from what was approved. ${parts.join(" ")} Reopen Actions to update.`, { tone: "warn" });
}

function renderActions() {
  const host = $("tab-actions");
  const rows = actionsShown();
  const mapped = mappedActions();
  const locked = isVerifiedStatus(state.actionsReviewStatus);
  const disable = locked
    ? ' disabled aria-disabled="true" data-force-disabled="true"'
    : "";
  const actionsVerifyOk = canVerifyActionSet({
    actions: rows,
    reviewStatus: state.actionsReviewStatus,
    saveStatus: state.actionsSaveStatus,
    canEdit: canWrite(),
  });
  const actionsVerifyHint = actionSetVerifyPendingCopy({
    actions: rows,
    reviewStatus: state.actionsReviewStatus,
    saveStatus: state.actionsSaveStatus,
  });
  const actionsDecision = combineApproval(actionsVerifyOk, actionsVerifyHint, "actions");
  host.innerHTML = `
    <div class="section-card${locked ? " is-verified" : ""}">
      <div class="ux6-section-head">
      <div class="section-title-row">
        <h3 class="section-title">Pharmacological action</h3>
        ${chip(reviewStatusChipClass(state.actionsReviewStatus), humanStatus(state.actionsReviewStatus))}
        ${tipHtml("Pharmacological action", "These come from the diseases / conditions chosen above, through the Diseases & Actions list. They cannot be typed in. Approve when the set is right.")}
      </div>
      <div class="ux6-section-actions">
      ${autosaveHtml(state.actionsSaveStatus, "actionsAutosave")}
      ${stageSaverHtml("actions")}
      <div class="action-row">
        ${
          locked
            ? `${
          preEntryReopenButton({
            kind: "actions",
            id: "btnReopenActions",
            label: "Reopen Actions",
          })
        }`
            : `<button type="button" class="icon-btn with-label primary ea-btn ea-btn--primary" id="btnVerifyActions" data-edit-action="true"${
          actionsDecision.ok ? "" : " data-force-disabled=\"true\""
        }${actionsDecision.code ? ` data-block-code="${escapeHtml(actionsDecision.code)}"` : ""}${
          actionsDecision.reason ? ` title="${escapeHtml(actionsDecision.reason)}"` : ""
        }>Approve</button>`
        }
      </div>
      ${approvalNoticeHtml("actions")}
      ${
        locked
          ? ""
          : `<p class="disabled-reason" id="actionsVerifyHint"${actionsDecision.reason ? "" : " hidden"}>${escapeHtml(actionsDecision.reason)}</p>`
      }
      </div>
      </div>
      ${locked ? lockNoteHtml() : ""}
      ${actionDetailsHtml(mapped, locked)}
      <p class="ea-goes">Goes to the portal</p>
      <div class="ea-tags">${
        rows.filter((item) => safeText(item)).map((item) => `<span class="ea-tag ea-tag--static">${escapeHtml(item)}</span>`).join("")
        || factHtml("None yet", { tone: "warn" })
      }</div>
      ${specifyHtml(mapped, rows)}
      ${locked ? actionDifferenceHtml(mapped) : ""}
    </div>`;
  decorateActions();
  syncActionsVerifyUi();
}

function copyCardSubline(hasCopy, copy, pick) {
  if (pick?.file) {
    const prefix = hasCopy ? "Replace with" : "Selected";
    return `${prefix} ${displayText(pick.file.name)} / ${displayText(pick.file.type || "-")} / ${formatFileSize(pick.file.size)}`;
  }
  if (hasCopy && copy) {
    return `${displayText(copy.original_file_name)} / ${displayText(copy.mime_type)} / ${formatFileSize(copy.file_size_bytes)} / ${copy.created_at ? String(copy.created_at).slice(0, 10) : "-"}`;
  }
  return "PDF only, up to 2 MB";
}

function copyCardActions(hasCopy, pick, canUpload) {
  if (pick?.file) {
    return `<button type="button" class="icon-btn with-label primary ea-btn ea-btn--primary" id="btnUploadCopy" data-edit-action="true"${
      canUpload ? "" : ` data-force-disabled="true"`
    }>Upload copy</button>
        <button type="button" class="icon-btn with-label ea-btn ea-btn--secondary" id="btnCancelCopy">Cancel</button>`;
  }
  if (hasCopy) {
    return `<button type="button" class="icon-btn with-label ea-btn ea-btn--secondary" id="btnOpenCopy">Open copy</button>
        <button type="button" class="icon-btn with-label ea-btn ea-btn--secondary" id="btnReplaceCopy" data-edit-action="true">Replace copy</button>`;
  }
  return `<button type="button" class="icon-btn with-label ea-btn ea-btn--secondary" id="btnChooseCopy" data-edit-action="true" aria-label="Choose approved product copy file" title="PDF only, up to 2 MB.">Choose file</button>`;
}

function resolveReturnFocus(returnFocus, returnFocusId) {
  if (returnFocus && typeof returnFocus === "object" && typeof returnFocus.focus === "function") {
    return returnFocus;
  }
  const id =
    (typeof returnFocus === "string" && returnFocus) ||
    (typeof returnFocusId === "string" && returnFocusId) ||
    "";
  return id ? document.getElementById(id) : null;
}

function openQcConfirm(options) {
  const {
    title,
    message,
    okLabel,
    cancelLabel,
    returnFocusId,
    returnFocus,
    idPrefix,
    reasonRequired,
    attestLabel,
    extraText,
    cancelClassName,
    okClassName,
    choices,
  } = options || {};
  if (openQcConfirm.showing === true) return Promise.resolve(false);
  openQcConfirm.showing = true;
  const prefix = idPrefix || "qcConfirm";
  const trigger = resolveReturnFocus(returnFocus, returnFocusId);
  const focusId =
    (typeof returnFocusId === "string" && returnFocusId) ||
    (typeof returnFocus === "string" && returnFocus) ||
    "";
  const gated = reasonRequired === true || Boolean(attestLabel);
  return new Promise((resolve) => {
    let closed = false;
    const backdrop = document.createElement("div");
    backdrop.id = `${prefix}Backdrop`;
    backdrop.className = "sasv-modal-backdrop ea-source-resolve";
    const dialog = document.createElement("div");
    dialog.id = `${prefix}Dialog`;
    dialog.className = "sasv-modal";
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-labelledby", `${prefix}Title`);
    dialog.tabIndex = -1;
    const header = document.createElement("div");
    header.className = "sasv-modal__header";
    const titleEl = document.createElement("h2");
    titleEl.id = `${prefix}Title`;
    titleEl.className = "sasv-modal__title";
    titleEl.textContent = String(title || "");
    header.append(titleEl);
    const body = document.createElement("div");
    body.id = `${prefix}Body`;
    body.className = "sasv-modal__body";
    const paragraph = document.createElement("p");
    paragraph.className = "sasv-modal__message";
    paragraph.textContent = String(message ?? "");
    body.append(paragraph);
    if (extraText) {
      const extra = document.createElement("p");
      extra.id = `${prefix}Extra`;
      extra.textContent = String(extraText);
      body.append(extra);
    }
    let choiceInput = null;
    if (choices) {
      const wrap = document.createElement("label");
      wrap.textContent = `${choices.label} `;
      choiceInput = document.createElement("select");
      choiceInput.id = `${prefix}Choice`;
      choiceInput.className = "sasv-control";
      for (const [value, text] of choices.options) choiceInput.append(new Option(text, value, false, value === choices.value));
      wrap.append(choiceInput);
      body.append(wrap);
    }
    let reasonInput = null;
    if (reasonRequired === true) {
      reasonInput = document.createElement("textarea");
      reasonInput.id = `${prefix}Reason`;
      body.append(reasonInput);
    }
    let attestInput = null;
    if (attestLabel) {
      attestInput = document.createElement("input");
      attestInput.type = "checkbox";
      attestInput.id = `${prefix}Attest`;
      const attestWrap = document.createElement("label");
      const attestText = document.createElement("span");
      attestText.textContent = ` ${attestLabel}`;
      attestWrap.append(attestInput, attestText);
      body.append(attestWrap);
    }
    const footer = document.createElement("div");
    footer.className = "sasv-modal__footer";
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.id = `${prefix}Cancel`;
    cancelBtn.className = cancelClassName || "icon-btn with-label";
    cancelBtn.textContent = String(cancelLabel || "Cancel");
    const okBtn = document.createElement("button");
    okBtn.type = "button";
    okBtn.id = `${prefix}Ok`;
    okBtn.className = okClassName || "icon-btn with-label primary";
    okBtn.textContent = String(okLabel || "OK");
    if (gated) okBtn.disabled = true;
    footer.append(cancelBtn, okBtn);
    dialog.append(header, body, footer);
    backdrop.append(dialog);

    const syncOk = () => {
      if (!gated) return;
      const note = String(reasonInput?.value || "").trim();
      const reasonOk = reasonRequired !== true || (note.length >= 10 && note.length <= 2000);
      const attestOk = !attestLabel || attestInput.checked === true;
      okBtn.disabled = !(reasonOk && attestOk);
    };
    reasonInput?.addEventListener("input", syncOk);
    attestInput?.addEventListener("change", syncOk);

    const close = (accepted) => {
      if (closed) return;
      closed = true;
      openQcConfirm.showing = false;
      document.removeEventListener("keydown", onKeydown, true);
      backdrop.remove();
      const button = (focusId && document.getElementById(focusId)) || trigger;
      if (button && typeof button.focus === "function") button.focus();
      if (accepted && typeof accepted === "object") resolve(accepted);
      else resolve(accepted === true);
    };

    const onKeydown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        close(false);
        return;
      }
      trapModalTab(event, `${prefix}Dialog`);
    };

    backdrop.addEventListener("click", (event) => {
      if (event.target === backdrop) close(false);
    });
    cancelBtn.addEventListener("click", () => close(false));
    okBtn.addEventListener("click", () => {
      if (okBtn.disabled) return;
      if (gated) {
        close({
          ok: true,
          reasonNote: String(reasonInput?.value || "").trim(),
          attest: attestInput ? attestInput.checked === true : true,
        });
        return;
      }
      close(choiceInput ? { ok: true, choice: choiceInput.value } : true);
    });
    document.body.append(backdrop);
    document.addEventListener("keydown", onKeydown, true);
    cancelBtn.focus();
  });
}

function renderEvidence() {
  const host = $("tab-evidence");
  queueDocumentStateLoad();
  const evidence = state.evidence || {};
  const copy = state.copy;
  const pick = state.copyPick;
  const hasCopy = Boolean(copy?.storage_path) || evidence.approved_product_copy_present === true;
  const expectedName = state.copyContract?.expected_file_name || "";
  const canonicalCopy = state.docMode === "canonical";
  const desc = canonicalCopy ? describeApprovedCopy(state.docState) : null;
  const canUpload = canonicalCopy
    ? Boolean(pick?.file) && !pick?.error && desc.canUpload
    : governedCopyUploadReady({ file: pick?.file, contract: state.copyContract }) && !pick?.error;
  const copyChip = canonicalCopy
    ? chip(TONE_CLASS[desc.tone] || "gray", desc.label)
    : pick?.file || !hasCopy ? chip("neutral", "Pending") : chip("success", "Present");
  const copyCard = canonicalCopy ? canonicalCopyCardHtml({ copy, pick, desc, copyChip, canUpload, hasCopy }) : state.docMode !== "legacy" ? pendingCopyCardHtml() : `
    <div class="section-card ea-copy-card">
      <div class="ea-copy-head">
        <div class="ea-copy-title-group">
          <h3 class="section-title">Approved Product Copy</h3>
          ${copyChip}
        </div>
        <div class="ea-copy-actions">${copyCardActions(hasCopy, pick, canUpload)}</div>
      </div>
      <p class="ea-copy-sub muted-note">${escapeHtml(copyCardSubline(hasCopy, copy, pick))}</p>
      ${pick?.error ? `<p class="ea-copy-sub muted-note ea-autosave is-failed" aria-live="polite">${escapeHtml(pick.error)}</p>` : ""}
      <div class="ea-expected-file">
        <span class="meta-label">Expected filename</span>
        <div class="ea-expected-file-row">
          <span class="ea-expected-file-name" id="eaExpectedFileName">${escapeHtml(expectedName || "Unavailable")}</span>
          <button type="button" class="icon-btn with-label ea-btn ea-btn--secondary" id="btnCopyExpectedFileName"${expectedName ? "" : " disabled"}>Copy</button>
        </div>
      </div>
      ${state.copyContractError ? `<p class="muted-note ea-autosave is-failed ea-copy-contract-error" aria-live="polite">${escapeHtml(state.copyContractError)}</p>` : ""}
      <input id="fldCopyFile" class="ea-copy-file" type="file" accept="application/pdf,.pdf" hidden data-edit-action="true" />
    </div>`;
  host.innerHTML = `
    <div class="ea-docs-grid" data-testid="documents">
      ${copyCard}
      <div id="stabilityReportHost" data-testid="stability-host"></div>
    </div>`;
  stabilityReportUi.mount(Number(state.selectedProductId));
  applyPermissionUi();
  programme?.paintWorkspace();
}

function gateStatus(met, blocked) {
  if (blocked) return { label: "Blocked", cls: "danger" };
  if (met) return { label: "Met", cls: "success" };
  return { label: "Pending", cls: "neutral" };
}

function workerStatusLabel(status) {
  return status?.label || "Disconnected";
}

function toolbarWorkerStatusText() {
  if (!workerApiAvailable()) return "Unavailable";
  return workerStatusLabel(state.workerStatus);
}

function isConnectPrimaryState(workerState) {
  return !workerState || workerState === "IDLE" || workerState === "FAILED";
}

function workerStatusTone(workerState, available) {
  if (!available || !workerState || workerState === "IDLE") return "neutral";
  if (workerState === "AUTH_REQUIRED") return "warning";
  if (workerState === "READY") return "success";
  if (workerState === "FAILED") return "danger";
  return "neutral";
}

let workerMenuOpen = false;
let lastWorkerToolbarKey = "";

function closeWorkerMenu({ restoreFocus = false } = {}) {
  const menu = $("eaWorkerMenu");
  const more = $("btnWorkerMenuTrigger");
  workerMenuOpen = false;
  if (menu) menu.hidden = true;
  if (more) more.setAttribute("aria-expanded", "false");
  if (restoreFocus) more?.focus();
}

function positionWorkerMenu() {
  const menu = $("eaWorkerMenu");
  const more = $("btnWorkerMenuTrigger");
  if (!menu || !more || menu.hidden) return;
  const rect = more.getBoundingClientRect();
  menu.style.top = `${Math.round(rect.bottom + 4)}px`;
  menu.style.right = `${Math.round(Math.max(8, window.innerWidth - rect.right))}px`;
  menu.style.left = "auto";
}

function openWorkerMenu() {
  const menu = $("eaWorkerMenu");
  const more = $("btnWorkerMenuTrigger");
  if (!menu || !more) return;
  workerMenuOpen = true;
  menu.hidden = false;
  more.setAttribute("aria-expanded", "true");
  positionWorkerMenu();
  menu.querySelector('.ea-worker-menuitem:not([hidden]):not(:disabled):not([aria-disabled="true"])')?.focus();
}

function toggleWorkerMenu() {
  if (workerMenuOpen) closeWorkerMenu();
  else openWorkerMenu();
}

function setMenuActionDisabled(el, disabled) {
  setForceDisabled(el, disabled);
  if (!el) return;
  if (disabled) el.setAttribute("aria-disabled", "true");
  else el.removeAttribute("aria-disabled");
}

const STOP_BROWSER_HINT =
  "Stop Browser — closes the dedicated browser; does not log out of e-Aushadhi.";

function syncWorkerActionVisibility(connectPrimary) {
  const stop = $("btnWorkerStop");
  const connect = $("btnWorkerConnect");
  if (!stop || !connect) return;
  connect.hidden = !connectPrimary;
  stop.hidden = connectPrimary;
  stop.title = STOP_BROWSER_HINT;
  stop.setAttribute("aria-label", STOP_BROWSER_HINT);
}

function captureToolbarTitle() {
  const outcome = state.workerCaptureResult?.ok === true ? state.workerCaptureResult.auth_outcome : "";
  if (outcome) return `Capture Portal Contract (last: ${outcome})`;
  return "Capture Portal Contract";
}

function setForceDisabled(el, disabled) {
  if (!el) return;
  if (disabled) el.dataset.forceDisabled = "true";
  else delete el.dataset.forceDisabled;
}

function syncWorkerToolbarUi() {
  const available = workerApiAvailable();
  const status = state.workerStatus;
  const busy = state.busy;
  const workerState = status?.state;
  const connectPrimary = isConnectPrimaryState(workerState);
  const connectDisabled =
    !available ||
    busy ||
    (workerState && workerState !== "IDLE" && workerState !== "FAILED");
  const stopDisabled = !available || busy || !workerState || workerState === "IDLE";
  const recheckVisible = available && workerState === "AUTH_REQUIRED";
  const recheckDisabled = !available || busy || workerState !== "AUTH_REQUIRED";
  const captureEnabled = available && !busy && workerState === "READY";
  const folderDisabled = !available || busy || state.workerCaptureResult?.ok !== true;
  const toolbarKey = `${available ? "electron" : "pwa"}:${workerState || "none"}`;
  if (toolbarKey !== lastWorkerToolbarKey) closeWorkerMenu();
  lastWorkerToolbarKey = toolbarKey;
  syncWorkerActionVisibility(connectPrimary);
  const recheck = $("btnWorkerRecheckLogin");
  if (recheck) recheck.hidden = !recheckVisible;
  const statusEl = $("workerBrowserStatus");
  if (statusEl) statusEl.textContent = toolbarWorkerStatusText();
  const trigger = $("btnWorkerMenuTrigger");
  if (trigger) trigger.dataset.tone = workerStatusTone(workerState, available);
  setMenuActionDisabled($("btnWorkerConnect"), connectDisabled);
  setMenuActionDisabled($("btnWorkerRecheckLogin"), recheckDisabled);
  setMenuActionDisabled($("btnWorkerStop"), stopDisabled);
  setMenuActionDisabled($("btnWorkerCapture"), !captureEnabled);
  setMenuActionDisabled($("btnWorkerOpenCapture"), folderDisabled);
  const captureBtn = $("btnWorkerCapture");
  if (captureBtn) {
    const title = captureToolbarTitle();
    captureBtn.title = title;
    captureBtn.setAttribute("aria-label", title);
  }
  applyPermissionUi();
  ["btnWorkerConnect", "btnWorkerRecheckLogin", "btnWorkerStop", "btnWorkerCapture", "btnWorkerOpenCapture"].forEach((id) => {
    const el = $(id);
    if (!el) return;
    if (el.disabled) el.setAttribute("aria-disabled", "true");
    else el.removeAttribute("aria-disabled");
  });
  if (workerMenuOpen) positionWorkerMenu();
}

function refreshReadinessIfActive() {
  if (!state.selectedProductId) return;
  if (state.tab === "overview") renderReadiness();
  else if (state.tab === "composition") renderComposition();
  else if (state.tab === "qc") qcRegisterUi.paintPortal();
}

// TEMPORARY placeholder for a server that has not been migrated yet; on the migrated server the name is bound from the registered report (removed in the post-cutover cleanup).

function qcIstStamp(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const formatted = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
  return `${formatted} IST`;
}

function productDetailsConfirmBodyHtml(mode) {
  if (mode === "recover") {
    return `<p><strong>${escapeHtml(selectedEntryProductName())}</strong> already exists in e-Aushadhi.</p>
      <p>No Save will occur.</p>
      <p>The existing portal record will be reread and adopted only if all governed Product Details fields match exactly.</p>
      <p>No Composition or final Submit will occur.</p>`;
  }
  const resumeNote =
    mode === "resume"
      ? "<p>An interrupted Product Details run was detected. Confirming will resume/reconcile the existing run on the same worker run id.</p>"
      : "";
  return `${resumeNote}
    <p><strong>${escapeHtml(selectedEntryProductName())}</strong> (Product ${Number(state.selectedProductId)})</p>
    <ul>
      <li>Product Details only - will write to the Government e-Aushadhi portal</li>
      <li>Will NOT add Composition</li>
      <li>Will NOT final-submit the product</li>
      <li>Will attach the checked approved product copy held in the system</li>
    </ul>`;
}

function closeProductDetailsConfirm(accepted) {
  const trigger = state.productDetailsConfirm.trigger;
  const resolve = state.productDetailsConfirm.resolve;
  state.productDetailsConfirm = {
    open: false,
    mode: null,
    trigger: null,
    resolve: null,
  };
  const backdrop = $("productDetailsConfirmBackdrop");
  if (backdrop) backdrop.hidden = true;
  if (trigger && typeof trigger.focus === "function") trigger.focus();
  if (typeof resolve === "function") resolve(accepted === true);
}

function openProductDetailsConfirmModal({ mode, trigger }) {
  const normalizedMode = mode === "resume" || mode === "recover" ? mode : "start";
  const title = $("productDetailsConfirmTitle");
  const body = $("productDetailsConfirmBody");
  const okBtn = $("productDetailsConfirmOk");
  if (title) {
    title.textContent =
      normalizedMode === "recover"
        ? "Recover Saved Portal Identity"
        : normalizedMode === "resume"
        ? "Resume Product Details"
        : "Start Product Details";
  }
  if (body) body.innerHTML = productDetailsConfirmBodyHtml(normalizedMode);
  if (okBtn) {
    okBtn.textContent =
      normalizedMode === "recover"
        ? "Confirm & Recover"
        : normalizedMode === "resume"
          ? "Resume & Continue"
          : "Confirm & Start";
  }
  state.productDetailsConfirm = {
    open: true,
    mode: normalizedMode,
    trigger: trigger || null,
    resolve: null,
  };
  const backdrop = $("productDetailsConfirmBackdrop");
  if (backdrop) backdrop.hidden = false;
  return new Promise((resolve) => {
    state.productDetailsConfirm.resolve = resolve;
    $("productDetailsConfirmDialog")?.focus();
    requestAnimationFrame(() => {
      okBtn?.focus();
    });
  });
}

function closeCompositionConfirm(accepted) {
  const { trigger, resolve } = state.compositionConfirm;
  state.compositionConfirm = { open: false, trigger: null, resolve: null };
  const backdrop = $("compositionConfirmBackdrop");
  if (backdrop) backdrop.hidden = true;
  trigger?.focus?.();
  if (typeof resolve === "function") resolve(accepted === true);
}

function openCompositionConfirmModal(trigger) {
  const lineId = Number(trigger?.dataset?.compositionStartLine);
  const line = (state.workerCompositionPreview?.missingLines || []).find((item) => Number(item.sourceCompositionLineId) === lineId);
  const target = $("compositionConfirmTarget");
  if (target) target.textContent = `${$("workspaceTitle")?.textContent || "Product"}: ${line?.ingredientName || `line ${lineId}`}`;
  state.compositionConfirm = { open: true, trigger: trigger || null, resolve: null };
  const backdrop = $("compositionConfirmBackdrop");
  if (backdrop) backdrop.hidden = false;
  return new Promise((resolve) => {
    state.compositionConfirm.resolve = resolve;
    $("compositionConfirmDialog")?.focus();
    requestAnimationFrame(() => $("compositionConfirmOk")?.focus());
  });
}

function closeCompositionStageVerifyConfirm(accepted) {
  const { trigger, resolve } = state.compositionStageVerifyConfirm;
  state.compositionStageVerifyConfirm = { open: false, trigger: null, resolve: null };
  const backdrop = $("compositionStageVerifyConfirmBackdrop");
  if (backdrop) backdrop.hidden = true;
  trigger?.focus?.();
  if (typeof resolve === "function") resolve(accepted === true);
}

function openCompositionStageVerifyConfirmModal(trigger) {
  const target = $("compositionStageVerifyTarget");
  if (target) target.textContent = $("workspaceTitle")?.textContent || "Product";
  const count = $("compositionStageVerifyCount");
  if (count) count.textContent = `All ${state.workerCompositionPreview?.governedCount ?? ""} approved Composition rows currently match the portal.`;
  state.compositionStageVerifyConfirm = { open: true, trigger: trigger || null, resolve: null };
  const backdrop = $("compositionStageVerifyConfirmBackdrop");
  if (backdrop) backdrop.hidden = false;
  return new Promise((resolve) => {
    state.compositionStageVerifyConfirm.resolve = resolve;
    $("compositionStageVerifyConfirmDialog")?.focus();
    requestAnimationFrame(() => $("compositionStageVerifyConfirmOk")?.focus());
  });
}

function workerProductDetailsPreviewHtml(preview) {
  const attrs = 'id="workerProductDetailsPreviewResult" role="status"';
  const blockers = preview.preview?.blockers || preview.blockers || [];
  if (preview.preview?.resumeEnabled === true) return note("An earlier entry can be resumed.", attrs);
  if (preview.liveArmed === false) return note("Product Details entry is switched off in this app.", attrs);
  if (preview.preview?.startEnabled === true) return note("Portal page checked. You can enter the product.", attrs);
  return noteList("Before you can enter:", explainBlockers(blockers.length ? blockers : [preview.code]), attrs) || note("The portal check did not pass.", attrs);
}

function lastWorkerResultIsSaveAmbiguous() {
  const result = state.workerProductDetailsResult;
  if (!result) return false;
  return String(result.code || result.errorKind || "").toUpperCase() === "SAVE_AMBIGUOUS";
}

function reconcileIsNoneReady(result) {
  if (!result || result.ok !== true) return false;
  const outcome = String(
    result.outcome ?? result.reconcileOutcome ?? result.duplicateOutcome ?? result.code ?? "",
  ).toUpperCase();
  return outcome.includes("NONE");
}

function workerReconcileSummary(result) {
  if (!result) {
    return "Read-only reconciliation has not been run for the ambiguous save.";
  }
  return [result.code || (result.ok === true ? "OK" : "BLOCKED"), result.message || ""]
    .filter(Boolean)
    .join(" ");
}

function workerExactOneRecoverySummary(result) {
  if (!result) {
    return "Recover Saved Portal Identity has not been run.";
  }
  return [result.code || (result.ok === true ? "OK" : "BLOCKED"), result.message || ""]
    .filter(Boolean)
    .join(" ");
}

function formatRecoveryMismatchValue(value) {
  if (Array.isArray(value)) return JSON.stringify(value);
  if (value && typeof value === "object") {
    return `label=${String(value.label ?? "")}; value=${String(value.value ?? "")}`;
  }
  return value == null ? "null" : String(value);
}

function workerExactOneRecoveryMismatchHtml(result) {
  const items = Array.isArray(result?.compareMismatches)
    ? result.compareMismatches.slice(0, 12)
    : [];
  if (!items.length) return "";
  return `<div class="muted-note" id="workerExactOneRecoveryMismatches">
    <strong>Governed field mismatches</strong>
    <ul>${items
      .map(
        (item) => `<li>
          <strong>${escapeHtml(item?.path || "unknown")}</strong><br>
          Expected: ${escapeHtml(formatRecoveryMismatchValue(item?.expected))}<br>
          Actual: ${escapeHtml(formatRecoveryMismatchValue(item?.actual))}<br>
          Result: ${escapeHtml(item?.result || "MISMATCH")}
        </li>`,
      )
      .join("")}</ul>
  </div>`;
}

async function submitWorkerConnect() {
  if (!canWrite() || state.busy) return;
  state.busy = true;
  syncWorkerToolbarUi();
  try {
    const result = await connectWorkerBrowser();
    if (result?.state) state.workerStatus = result;
    if (result?.ok === false) {
      showToast(result.message || "Connect failed", "error");
    }
  } finally {
    state.busy = false;
    syncWorkerToolbarUi();
    refreshReadinessIfActive();
  }
}

async function submitWorkerRecheckLogin() {
  if (!canWrite() || state.busy) return;
  const status = state.workerStatus?.state;
  if (status !== "AUTH_REQUIRED") return;
  state.busy = true;
  syncWorkerToolbarUi();
  try {
    const result = await recheckWorkerLogin();
    if (result?.state) state.workerStatus = result;
    if (result?.ok === false) {
      showToast(result.message || "Login recheck failed", "error");
    }
  } finally {
    state.busy = false;
    syncWorkerToolbarUi();
    refreshReadinessIfActive();
  }
}

async function submitWorkerStop() {
  if (state.busy) return;
  state.busy = true;
  syncWorkerToolbarUi();
  try {
    const result = await stopWorkerBrowser();
    if (result?.state) state.workerStatus = result;
  } finally {
    state.busy = false;
    syncWorkerToolbarUi();
    refreshReadinessIfActive();
  }
}

async function submitWorkerProductDetailsPreview({ quiet = false } = {}) {
  if (!canWrite() || state.busy || !isProductDetailsEntryProduct(state.selectedProductId)) return;
  state.busy = true;
  syncWorkerToolbarUi();
  try {
    const token = await sessionAccessToken();
    const result = await previewWorkerProductDetails(state.selectedProductId, token);
    state.workerProductDetailsPreview = result;
    const recoveryReady =
      result?.ok === true &&
      (result?.code === "RECOVERY_PREFLIGHT_PASS" ||
        result?.preview?.ambiguousSaveExactOneRecoverable === true);
    if (quiet) return;
    if (recoveryReady) {
      showToast("Recovery preview ready.", "success");
    } else if (result?.ok === false || result?.preview?.startEnabled !== true) {
      showToast("Not ready to enter yet. See what is needed on the Product Details entry card.", "info");
    } else {
      showToast("Portal page checked.", "success");
    }
  } catch (error) {
    showToast(userMessageForError(error), "error");
  } finally {
    state.busy = false;
    syncWorkerToolbarUi();
    renderReadiness();
  }
}

async function submitWorkerProductDetailsStart() {
  if (!canWrite() || state.busy || !isProductDetailsEntryProduct(state.selectedProductId)) return;
  if (state.workerProductDetailsPreview?.preview?.resumeEnabled === true) {
    showToast("Use Resume Product Details for the interrupted run.", "info");
    return;
  }
  if (state.workerProductDetailsPreview?.preview?.startEnabled !== true) {
    showToast("Start Product Details is disabled until preview gates pass.", "info");
    return;
  }
  const ok = await openProductDetailsConfirmModal({
    mode: "start",
    trigger: $("btnWorkerProductDetailsStart"),
  });
  if (!ok) return;
  state.busy = true;
  syncWorkerToolbarUi();
  try {
    const token = await sessionAccessToken();
    const result = await startWorkerProductDetails(state.selectedProductId, token, {
      userConfirmed: true,
    });
    state.workerProductDetailsResult = result;
    if (result?.code === "LIVE_EXECUTION_NOT_ARMED") {
      showToast(result.message || "Live execution is disarmed.", "info");
    } else if (result?.ok === false) {
      // the attempt is now "in progress": the old check no longer holds, and the next check offers Resume entry
      state.workerProductDetailsPreview = null;
      showToast(result.message || "Product Details start blocked.", "error");
    } else if (result?.ok === true) {
      showToast(result.message || "Product Details completed.", "success");
    }
  } catch (error) {
    showToast(userMessageForError(error), "error");
  } finally {
    state.busy = false;
    syncWorkerToolbarUi();
    renderReadiness();
  }
}

async function submitWorkerProductDetailsResume() {
  if (!canWrite() || state.busy || !isProductDetailsEntryProduct(state.selectedProductId)) return;
  if (state.workerProductDetailsPreview?.preview?.resumeEnabled !== true) {
    showToast("Resume Product Details is disabled until preview enables resume.", "info");
    return;
  }
  const ok = await openProductDetailsConfirmModal({
    mode: "resume",
    trigger: $("btnWorkerProductDetailsResume"),
  });
  if (!ok) return;
  state.busy = true;
  syncWorkerToolbarUi();
  try {
    const token = await sessionAccessToken();
    const result = await resumeWorkerProductDetails(state.selectedProductId, token, {
      userConfirmed: true,
    });
    state.workerProductDetailsResult = result;
    if (result?.code === "LIVE_EXECUTION_NOT_ARMED") {
      showToast(result.message || "Live execution is disarmed.", "info");
    } else if (result?.ok === false) {
      showToast(result.message || "Product Details resume blocked.", "error");
    } else if (result?.ok === true) {
      showToast(result.message || "Product Details resumed.", "success");
    }
  } catch (error) {
    showToast(userMessageForError(error), "error");
  } finally {
    state.busy = false;
    syncWorkerToolbarUi();
    renderReadiness();
  }
}

async function submitWorkerReconcileAmbiguousSave() {
  if (!canWrite() || state.busy || !isProductDetailsEntryProduct(state.selectedProductId)) return;
  if (!isPortalDiseasesVerified(state.portalTextRow)) {
    showToast("Verify the portal projection before reconciling the ambiguous save.", "info");
    return;
  }
  state.busy = true;
  syncWorkerToolbarUi();
  try {
    const token = await sessionAccessToken();
    const result = await reconcileAmbiguousSaveProductDetails(state.selectedProductId, token, {
      userConfirmed: true,
    });
    state.workerReconcileResult = result;
    state.workerRebaseResult = null;
    if (result?.ok === false) {
      showToast(result.message || "Ambiguous-save reconciliation blocked.", "error");
    } else {
      showToast(result?.message || "Read-only reconciliation complete.", "success");
    }
  } catch (error) {
    showToast(userMessageForError(error), "error");
  } finally {
    state.busy = false;
    syncWorkerToolbarUi();
    renderReadiness();
  }
}

async function submitWorkerRebasePortalProjection() {
  if (!canWrite() || state.busy || !isProductDetailsEntryProduct(state.selectedProductId)) return;
  if (!reconcileIsNoneReady(state.workerReconcileResult)) {
    showToast("Rebase becomes available after reconciliation proves no portal duplicate.", "info");
    return;
  }
  state.busy = true;
  syncWorkerToolbarUi();
  try {
    const token = await sessionAccessToken();
    const result = await rebasePortalProjectionProductDetails(state.selectedProductId, token, {
      userConfirmed: true,
    });
    state.workerRebaseResult = result;
    if (result?.ok === false) {
      showToast(result.message || "Portal projection rebase blocked.", "error");
    } else {
      // Resume stays manual: never auto-resume after a rebase.
      showToast(
        result?.message || "Run authority rebased. Resume Product Details when ready.",
        "success",
      );
    }
  } catch (error) {
    showToast(userMessageForError(error), "error");
  } finally {
    state.busy = false;
    syncWorkerToolbarUi();
    renderReadiness();
  }
}

async function submitWorkerRecoverExactOneIdentity() {
  if (!canWrite() || state.busy || !isProductDetailsEntryProduct(state.selectedProductId)) return;
  if (!isPortalDiseasesVerified(state.portalTextRow)) {
    showToast("Verify the portal projection before recovering the saved portal identity.", "info");
    return;
  }
  const pdPreview = state.workerProductDetailsPreview;
  const recoverable =
    pdPreview?.preview?.ambiguousSaveExactOneRecoverable === true ||
    pdPreview?.ambiguousSaveExactOneRecoverable === true;
  if (!recoverable) {
    showToast("Recover Saved Portal Identity is only available for trusted EXACT_ONE recovery state.", "info");
    return;
  }
  const ok = await openProductDetailsConfirmModal({
    mode: "recover",
    trigger: $("btnWorkerRecoverExactOneIdentity"),
  });
  if (!ok) return;
  state.busy = true;
  syncWorkerToolbarUi();
  try {
    const token = await sessionAccessToken();
    const result = await recoverAmbiguousSaveExactOneProductDetails(
      state.selectedProductId,
      token,
      { userConfirmed: true },
    );
    state.workerExactOneRecoveryResult = result;
    if (result?.code === "LIVE_EXECUTION_NOT_ARMED") {
      showToast(result.message || "Live execution is disarmed.", "info");
    } else if (result?.ok === false) {
      showToast(result.message || "Identity recovery blocked.", "error");
    } else if (result?.ok === true) {
      showToast(result.message || "Portal identity adopted and verified.", "success");
    }
  } catch (error) {
    showToast(userMessageForError(error), "error");
  } finally {
    state.busy = false;
    syncWorkerToolbarUi();
    renderReadiness();
  }
}

async function submitPortalDetails() {
  if (!canWrite() || state.busy || !isProductDetailsEntryProduct(state.selectedProductId)) return;
  const productId = state.selectedProductId;
  const sent = portalDetailsUnconfirmed();
  state.workerProductDetailsResult = null;
  state.workerReconcileResult = null;
  state.workerRebaseResult = null;
  state.workerExactOneRecoveryResult = null;
  await submitWorkerProductDetailsPreview({ quiet: true });
  if (state.selectedProductId !== productId) return;
  const check = state.workerProductDetailsPreview;
  const flag = (name) => check?.preview?.[name] === true || check?.[name] === true;
  if (flag("ambiguousSaveExactOneRecoverable")) return submitWorkerRecoverExactOneIdentity();
  if (sent && flag("ambiguousSaveRecoverable")) {
    await submitWorkerReconcileAmbiguousSave();
    // nothing on the portal: get the earlier entry ready again; entering it stays a separate press
    if (reconcileIsNoneReady(state.workerReconcileResult)) return submitWorkerRebasePortalProjection();
    return;
  }
  if (check?.preview?.resumeEnabled === true) return submitWorkerProductDetailsResume();
  if (check?.preview?.startEnabled === true) return submitWorkerProductDetailsStart();
  showToast("Not ready to enter yet. See the Product Details entry card.", "info");
}

/** Something was sent to the portal and nothing has confirmed it yet. */
function portalDetailsUnconfirmed() {
  const stage = stageList(programme?.workspaceItem?.() || null).find((s) => s.tab === "details");
  const check = state.workerProductDetailsPreview;
  return lastWorkerResultIsSaveAmbiguous()
    || (stage?.portalVerified !== true && String(stage?.lastOutcome || "").toUpperCase() === "AMBIGUOUS")
    || check?.preview?.ambiguousSaveRecoverable === true || check?.ambiguousSaveRecoverable === true
    || check?.preview?.ambiguousSaveExactOneRecoverable === true || check?.ambiguousSaveExactOneRecoverable === true;
}

function refreshOverviewCards() {
  if (state.tab === "overview") paintPortalCards();
}

async function sessionAccessToken() {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  return session?.access_token;
}

async function submitWorkerCompositionPreview() {
  if (!canWrite() || state.busy || !state.selectedProductId) return;
  state.busy = true;
  renderComposition();
  refreshOverviewCards();
  let changed = false;
  try {
    const token = await sessionAccessToken();
    const productId = state.selectedProductId;
    let result = await previewWorkerComposition(productId, token);
    // a save left unclear is settled from the portal's own list; nothing is saved or retried
    let settled = null;
    const run = result?.activeRun;
    if (result?.ok === true && ["SAVE_ARMED", "SAVE_AMBIGUOUS"].includes(run?.runStatus)) {
      settled = await recoverWorkerCompositionRun(productId, run.runId, token, { userConfirmed: true });
      result = await previewWorkerComposition(productId, token);
      changed = true;
    }
    state.workerCompositionPreview = result;
    const unclear = settled && settled.ok !== true;
    if (classicalEntry() && !unclear && result?.ok === true) {
      const blockers = explainBlockers(result.blockers);
      const found = (result.matchedSourceLineIds || []).length > 0;
      showToast(blockers.length ? blockers.join(" ")
        : found ? "The row is on the portal."
        : result.liveArmed === false ? "Composition entry is switched off in this app."
        : "The row is not on the portal yet.", blockers.length ? "error" : "info");
    } else showToast(
      unclear ? "The last line could not be found on the portal. Check it there before anything else."
        : settled?.code === "SAVE_REJECTED" ? "The last line was not saved on the portal. It can be entered again."
        : result?.ok === true ? "Compared with the portal." : result?.message || "The portal could not be compared.",
      unclear || result?.ok !== true ? "error" : "info",
    );
  } finally {
    state.busy = false;
    renderComposition();
    refreshOverviewCards();
  }
  if (changed) await reloadSelected({ preserveDrafts: true, restoreComposition: true });
}

async function submitWorkerCompositionStart(trigger) {
  const preview = state.workerCompositionPreview;
  const lineId = Number(trigger?.dataset?.compositionStartLine);
  const eligible = Array.isArray(preview?.executionEligibleSourceLineIds)
    && preview.executionEligibleSourceLineIds.map(Number).includes(lineId)
    && preview?.entryEligible === true;
  if (!canWrite() || state.busy || !eligible || !state.selectedProductId) return;
  if (!(await openCompositionConfirmModal(trigger))) return;
  state.busy = true;
  renderComposition();
  try {
    const token = await sessionAccessToken();
    const result = await startWorkerCompositionLine(state.selectedProductId, lineId, token, { userConfirmed: true });
    state.workerCompositionResult = result;
    showToast(result?.message || (result?.ok ? "Composition line verified." : "Composition line execution stopped."), result?.ok ? "success" : "error");
    state.workerCompositionPreview = await previewWorkerComposition(state.selectedProductId, token);
  } finally {
    state.busy = false;
    renderComposition();
  }
}

function compositionLineName(preview, lineId) {
  return (preview?.missingLines || []).find((line) => Number(line.sourceCompositionLineId) === Number(lineId))?.ingredientName || `line ${lineId}`;
}

async function submitWorkerCompositionEnterAll() {
  const first = state.workerCompositionPreview;
  const productId = state.selectedProductId;
  if (!canWrite() || state.busy || !productId || first?.entryEligible !== true) return;
  const names = (first.missingSourceLineIds || []).map((id) => compositionLineName(first, id));
  const product = $("workspaceTitle")?.textContent || "Product";
  const classical = classicalEntry();
  const book = classical?.options?.find((o) => o.id === classical.record?.reference_option_id)?.label || "";
  const accepted = await confirmDialog(classical ? {
    title: "Enter the row on the government portal?",
    bodyHtml: `<p>${escapeHtml(product)}</p><p>AS PER TEXT \u00b7 ${escapeHtml(book)}</p><p>It is saved on the portal and read back to check it.</p>`,
    confirmLabel: "Enter on portal",
    returnFocus: $("btnWorkerCompositionEnterAll"),
  } : {
    title: `Enter ${names.length === 1 ? "1 line" : `${names.length} lines`} on the government portal?`,
    bodyHtml: `<p>${escapeHtml(product)}</p><ol>${names.map((name) => `<li>${escapeHtml(name)}</li>`).join("")}</ol><p>Each line is saved on the portal and read back before the next one. Entry stops at the first line that does not check out. You can stop it after any line.</p>`,
    confirmLabel: names.length === 1 ? "Enter the line" : `Enter ${names.length} lines`,
    returnFocus: $("btnWorkerCompositionEnterAll"),
  });
  if (!accepted || state.busy || state.selectedProductId !== productId || state.workerCompositionPreview !== first) return;
  const bulk = { productId, running: true, stopAsked: false, text: "" };
  state.compositionBulk = bulk;
  state.busy = true;
  renderComposition();
  refreshOverviewCards();
  try {
    const outcome = await enterCompositionLines({
      first,
      startLine: async (lineId) => startWorkerCompositionLine(productId, lineId, await sessionAccessToken(), { userConfirmed: true }),
      compare: async () => previewWorkerComposition(productId, await sessionAccessToken()),
      stillHere: () => state.selectedProductId === productId,
      stopAsked: () => bulk.stopAsked,
      onStep: (lineId, progress) => {
        bulk.text = `Entering ${compositionLineName(first, lineId)}: ${progress.entered.length} of ${progress.total} done.`;
        if (state.selectedProductId !== productId) return;
        state.workerCompositionPreview = progress.preview;
        renderComposition();
        refreshOverviewCards();
      },
    });
    const done = `${outcome.entered.length} of ${outcome.total} lines entered and checked.`;
    const at = outcome.failedId === null ? "" : compositionLineName(first, outcome.failedId);
    const why = {
      "": "",
      asked: `Stopped as you asked, before ${at}.`,
      changed: `Stopped before ${at} because another product was opened.`,
      blocked: `Stopped before ${at}: the portal comparison no longer allows it.`,
      save: `Stopped at ${at}. ${outcome.message || "The save was not verified."} Check this line on the portal.`,
      check: `Stopped at ${at}: it did not show on the portal when read back. Check this line on the portal.`,
      error: `Stopped at ${at}: the result is unclear. Check this line on the portal before trying again.`,
    }[outcome.reason];
    bulk.text = why ? `${done} ${why}` : done;
    if (classical) bulk.text = why ? `${outcome.message || "The row was not verified."} Check it on the portal.` : "Entered on the portal and checked.";
    if (state.selectedProductId === productId) {
      state.workerCompositionPreview = outcome.preview;
      state.workerCompositionResult = outcome.result || null;
    }
    showToast(bulk.text, outcome.reason === "" ? "success" : outcome.reason === "asked" ? "info" : "error");
  } finally {
    bulk.running = false;
    state.busy = false;
    renderComposition();
    refreshOverviewCards();
  }
  await reloadSelected({ preserveDrafts: true, restoreComposition: true });
}

async function submitWorkerCompositionVerifyStage() {
  const preview = state.workerCompositionPreview;
  const eligible =
    preview?.finalStageVerifyEligible === true &&
    preview?.stageVerifyEnabled === true &&
    canWrite() &&
    !state.busy &&
    Boolean(state.selectedProductId);
  if (!eligible) return;
  if (!(await openCompositionStageVerifyConfirmModal($("btnWorkerCompositionVerifyStage")))) return;
  state.busy = true;
  renderComposition();
  refreshOverviewCards();
  try {
    const token = await sessionAccessToken();
    const result = await verifyWorkerCompositionStage(state.selectedProductId, token, {
      userConfirmed: true,
    });
    state.workerCompositionResult = result;
    if (result?.code === "COMPOSITION_PORTAL_VERIFIED" && result?.ok === true) {
      showToast(result.message || "Composition stage is portal verified.", "success");
    } else {
      showToast(
        result?.message || "Composition stage verification stopped. Run Preview again.",
        "error",
      );
    }
    state.workerCompositionPreview = await previewWorkerComposition(state.selectedProductId, token);
    renderReadiness();
  } finally {
    state.busy = false;
    renderComposition();
    refreshOverviewCards();
  }
}

async function submitWorkerCapture() {
  if (!canWrite() || state.busy) return;
  const status = state.workerStatus?.state;
  if (status !== "READY") return;
  state.busy = true;
  syncWorkerToolbarUi();
  try {
    const token = await sessionAccessToken();
    const result = await captureWorkerPortalContract(token);
    state.workerCaptureResult = result;
    if (result?.ok === false) {
      showToast(result.message || "Portal contract capture failed", "error");
    } else {
      showToast("Portal contract capture saved locally.", "success");
    }
  } catch (error) {
    showToast(userMessageForError(error), "error");
  } finally {
    state.busy = false;
    syncWorkerToolbarUi();
    refreshReadinessIfActive();
  }
}

async function submitWorkerOpenCapture() {
  if (!canWrite() || state.busy) return;
  state.busy = true;
  syncWorkerToolbarUi();
  try {
    const token = await sessionAccessToken();
    const result = await openWorkerCaptureFolder(token);
    if (result?.ok === false) {
      showToast(result.message || "Could not open the capture folder", "error");
    }
  } catch (error) {
    showToast(userMessageForError(error), "error");
  } finally {
    state.busy = false;
    syncWorkerToolbarUi();
    refreshReadinessIfActive();
  }
}

function renderQc() {
  const host = $("tab-qc");
  if (!host) return;
  // Every product uses the one QC Register; in the desktop app it also carries the portal entry steps.
  qcRegisterUi.mount(Number(state.selectedProductId));
  applyPermissionUi();
}

/* ---- Overview: the two cards after the status board (final approval, portal entry) and their pop-up windows ---- */

const approvalSvg = (paths) => `<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;
const APPROVAL_ICONS = {
  power: approvalSvg('<path d="M8 2v6M4.700 4.300a5 5 0 1 0 6.600 0"/>'),
};

function approvalButton(id, icon, label, ok, reason) {
  return `<button type="button" class="ea-btn ea-btn--secondary ea-approval-btn" id="${id}" data-edit-action="true" aria-label="${escapeHtml(label)}" title="${escapeHtml(ok ? label : reason || label)}"${ok ? "" : ' data-force-disabled="true"'}>${APPROVAL_ICONS[icon]}<span class="ea-approval-btn-label">${escapeHtml(label)}</span></button>`;
}

/** One card in the look of the status cards above: header, where it stands in the flow, check rows, then its actions. */
function approvalCard({ id, title, info, step, rows, fields, actions }) {
  return `<section class="eap-group eap-lane ea-approval-card" id="${id}">
    <header class="eap-group-head"><h3 class="eap-group-title">${escapeHtml(title)}</h3>${info}</header>
    <div class="eap-lane-body"><p class="ea-approval-step">${escapeHtml(step)}</p><ul class="eap-chklist">${rows}</ul>${fields}${actions ? `<div class="ea-approval-actions">${actions}</div>` : ""}</div>
  </section>`;
}

const approvalField = (id, label, value) => `<div class="form-field"><label for="${id}">${escapeHtml(label)}</label><textarea id="${id}" class="sasv-control" rows="2" data-edit-action="true">${escapeHtml(value)}</textarea></div>`;

/* ---- Portal entry cards: one look on the Overview and on the tabs (desktop app; locked in the web app) ---- */

const QC_NOT_NEEDED_TEXT = "Nothing to enter in the portal's QC Register for this product.";
const QC_ACCESS_NEEDS_STUDY_TEXT = "'Apply for access of shelf life' is chosen, so the portal needs a real stability study. 'Not applicable' is not enough.";
const LOCKED_TEXT = { details: "Enter the product details on the portal.", composition: "Compare and enter the ingredient lines on the portal.", qc: "Save the stability study on the portal." };

const portalConnected = () => state.workerStatus?.state === "READY";

const isClassicalProduct = () => String(programme?.workspaceItem?.()?.classification || "").toLowerCase() === "classical";
const shelfLifeAccessSought = () => state.dossierPortalFields?.portal_shelfmonth_route === "Applyforaccessofshelflife";
/** Portal manual (legacy licence, Q.C. Register): mandatory for proprietary, and for classical only when shelf-life access is sought. */
const qcEntryNotNeeded = () => isClassicalProduct() && !shelfLifeAccessSought();

/** Where the three parts stand, from the server's stage read and the product's portal status. */
function portalFacts() {
  const stages = stageList(programme?.workspaceItem?.() || null);
  const of = (tab) => stages.find((s) => s.tab === tab) || null;
  const stage = currentPortalStage();
  const productApproved = isVerifiedStatus(state.review?.review_status ?? state.queueRow?.review_status);
  const detailsOnPortal = of("details")?.portalVerified === true || ["entered", "verified", "update"].includes(stage);
  return {
    stage,
    productApproved,
    detailsOnPortal,
    detailsDone: of("details")?.portalVerified === true || ["verified", "update", "submitted"].includes(stage),
    compositionDone: of("composition")?.portalVerified === true || state.workerCompositionPreview?.stage?.stage_status === "PORTAL_VERIFIED" || stage === "submitted",
    studyApproved: of("qc")?.approval?.tone === "success",
    qcDone: of("qc")?.portalVerified === true || stage === "submitted",
  };
}

function productDetailsPortalCardHtml() {
  const title = "Product Details entry";
  const id = "portalCardDetails";
  if (!workerApiAvailable()) return lockedCard({ id, title, text: LOCKED_TEXT.details, cls: "worker-product-details-card" });
  const facts = portalFacts();
  const connected = portalConnected();
  const preview = state.workerProductDetailsPreview;
  const result = state.workerProductDetailsResult;
  const usable = facts.productApproved && connected;
  const unconfirmed = portalDetailsUnconfirmed();
  const stage = stageList(programme?.workspaceItem?.() || null).find((s) => s.tab === "details");
  const interrupted = preview?.preview?.resumeEnabled === true || Boolean(stage?.activeRunId)
    || String(state.queueRow?.entry_status || "").toUpperCase() === "IN_PROGRESS";
  const blockers = preview && preview.preview?.startEnabled !== true && preview.preview?.resumeEnabled !== true && !unconfirmed;
  // one line saying where the entry stands, and at most one button
  const [status, button] = facts.detailsDone ? ["Saved on the portal and confirmed.", null]
    : !facts.productApproved ? ["Approve the product first.", null]
    : !connected ? ["Connect the portal browser and sign in.", null]
    : unconfirmed ? ["Sent to the portal, not yet confirmed.", { id: "btnWorkerReconcileAmbiguous", icon: "search", label: "Confirm on portal" }]
    : interrupted ? [result?.ok === false ? "Stopped before saving. Nothing was saved." : "An earlier attempt did not finish.", { id: "btnWorkerProductDetailsResume", icon: "resume", label: "Try again" }]
    : ["Ready to enter.", { id: "btnWorkerProductDetailsStart", icon: "upload", label: "Enter on portal" }];
  const failed = !facts.detailsDone && result?.ok === false ? result.message || plainCode(result.code) : "";
  const recoverFailed = !facts.detailsDone && state.workerExactOneRecoveryResult?.ok === false ? state.workerExactOneRecoveryResult : null;
  const body = [
    note(status, 'role="status"'),
    usable && blockers ? workerProductDetailsPreviewHtml(preview) : "",
    failed && failed !== status ? note(failed, 'id="workerProductDetailsStartResult"') : "",
    recoverFailed ? note(recoverFailed.message || plainCode(recoverFailed.code), 'id="workerExactOneRecoveryResult"') + workerExactOneRecoveryMismatchHtml(recoverFailed) : "",
  ].join("");
  const actions = button ? portalButton({ ...button, enabled: usable && !state.busy, primary: true }) : "";
  return portalCard({ id, title, cls: "worker-product-details-card", state: facts.detailsDone ? "done" : facts.productApproved ? "next" : "waiting", body, actions, openTab: "details" });
}

/** The Composition card. On its own tab it carries the line buttons; on the Overview it sends you there for them. */
function compositionPortalExecutionHtml({ overview = false } = {}) {
  if (!state.selectedProductId) return "";
  const title = "Composition entry";
  const id = overview ? "portalCardComposition" : "";
  const cls = overview ? "" : "composition-portal-execution";
  const classical = classicalEntry();
  if (classical && !workerApiAvailable()) return classicalCompositionHtml(classical, { overview, title, id });
  if (!workerApiAvailable()) return lockedCard({ id, title, text: LOCKED_TEXT.composition, cls, button: "Compare with portal" });
  const facts = portalFacts();
  const preview = state.workerCompositionPreview;
  const connected = portalConnected();
  const done = facts.compositionDone;
  const bookApproved = !classical || classical.record?.review_status === "VERIFIED";
  const usable = !done && facts.productApproved && facts.detailsOnPortal && connected && bookApproved;
  const ready = usable && !state.busy;
  const missing = Array.isArray(preview?.missingSourceLineIds) ? preview.missingSourceLineIds : [];
  const lineNames = new Map((preview?.missingLines || []).map((line) => [Number(line.sourceCompositionLineId), line.ingredientName]));
  const bulk = state.compositionBulk?.productId === state.selectedProductId ? state.compositionBulk : null;
  const matched = Array.isArray(preview?.matchedSourceLineIds) ? preview.matchedSourceLineIds.length : 0;
  const verify = preview?.stageVerifyEnabled === true && preview?.finalStageVerifyEligible === true;
  const off = preview?.liveArmed === false;
  const compare = { id: overview ? "btnWorkerCompositionCompare" : "btnWorkerCompositionPreview", icon: "search", label: "Compare with portal" };
  const button = !usable ? null
    : bulk?.running ? { id: "btnWorkerCompositionStopAll", icon: "lock", label: bulk.stopAsked ? "Stopping after this line" : "Stop after this line", enabled: !bulk.stopAsked, editAction: false }
    : !preview ? compare
    : verify ? { id: "btnWorkerCompositionVerifyStage", icon: "check", label: classical ? "Confirm on portal" : "Confirm all lines" }
    : missing.length && preview.entryEligible === true && !off ? { id: "btnWorkerCompositionEnterAll", icon: "upload", label: classical ? "Enter on portal" : missing.length === 1 ? `Enter ${lineNames.get(Number(missing[0])) || "the last line"}` : `Enter ${missing.length} lines` }
    : { ...compare, label: "Compare again" };
  if (classical) {
    // no sentences in the cards: what is still needed is a tick row, and pressing the button says it in a toast
    const waitingFor = done ? null
      : !facts.productApproved ? ["Product approved", "To do", "Approve the product first."]
      : !facts.detailsOnPortal ? ["Product Details on the portal", "To do", "Enter the Product Details on the portal first."]
      : !connected ? ["Portal browser", "Not connected", "Connect the portal browser and sign in."]
      : null;
    const shownButton = button && portalButton({ enabled: ready, ...button, primary: true });
    const why = !done && bookApproved && !usable && waitingFor
      ? portalButton({ ...compare, id: "btnClassicalWhy", enabled: !state.busy, primary: true, data: `data-classical="why" data-why="${escapeHtml(waitingFor[2])}"` })
      : "";
    return classicalCompositionHtml(classical, { overview, title, id, waitingFor, found: matched > 0,
      portalAction: !done && bookApproved ? why || shownButton || "" : "", state: done ? "done" : ready ? "next" : "waiting" });
  }
  const status = done ? "On the portal and confirmed."
    : !facts.productApproved ? "Approve the product first."
    : !facts.detailsOnPortal ? "Enter the Product Details on the portal first."
    : !connected ? "Connect the portal browser and sign in."
    : bulk?.running ? bulk.text || "Entering."
    : !preview ? "Not yet compared with the portal."
    : `${matched} of ${preview.governedCount ?? 0} lines are on the portal.${preview.activeRun ? " An entry is still in progress." : ""}`;
  const body = [
    note(status, 'role="status"'),
    !done && bulk && !bulk.running ? note(bulk.text) : "",
    usable && preview ? noteList("Needs attention:", explainBlockers(preview.blockers)) : "",
    usable && off ? note("Composition entry is switched off in this app.") : "",
  ].join("");
  const actions = button ? portalButton({ enabled: ready, ...button, primary: true }) : "";
  return portalCard({ id, title, cls, state: done ? "done" : ready ? "next" : "waiting", body, actions, openTab: overview ? "composition" : "" });
}

function classicalCompositionHtml(ref, { overview, title, id, waitingFor = null, found = false, portalAction = "", state: cardState = "" }) {
  const onPortal = portalFacts().compositionDone;
  if (overview) {
    const state_ = cardState || (onPortal ? "done" : ref.record?.review_status === "VERIFIED" ? "waiting" : "next");
    // the "why" button answers on the Composition tab; here the tick rows say it
    const actions = portalAction.includes('data-classical="why"') ? "" : portalAction;
    return portalCard({ id, title, cls: "", state: state_, rows: classicalPortalRows(ref, { onPortal, found, waitingFor }), actions, openTab: "composition" });
  }
  // the class is what renderComposition carries over between redraws
  return `<div class="composition-portal-execution ea-classical">${classicalEntryHtml(ref, {
    canWrite: canWrite(),
    isApprover: state.myRoles?.is_approver === true,
    busy: state.busy,
    onPortal,
    portalAction,
  })}</div>`;
}

async function handleClassicalAction(event) {
  const button = event.target.closest("[data-classical]");
  const ref = classicalEntry();
  if (!button || !ref || button.disabled) return;
  const action = button.dataset.classical;
  if (action === "why") return showToast(button.dataset.why, "info");
  const done = async (message) => {
    await reloadSelected({ preserveDrafts: true, restoreComposition: true });
    showToast(message, "success");
  };
  if (action === "reopen") {
    openLineDialog({
      title: "Reopen the book reference",
      bodyHtml: '<div class="form-field"><label for="eaClassicalReason">Reason</label><input id="eaClassicalReason" class="sasv-control" type="text"></div>',
      okLabel: "Reopen",
      trigger: button,
      onSubmit: async ({ close, showError }) => {
        const reason = $("eaClassicalReason")?.value.trim();
        if (!reason) return showError("Say why it is being reopened.");
        try {
          await reopenClassicalReference(ref, reason);
        } catch (err) {
          return showError(classicalErrorText(err));
        }
        close();
        await done("Reopened.");
      },
    });
    return;
  }
  button.disabled = true;
  try {
    if (action === "save") await saveClassicalReference(ref, classicalSelectedId(ref));
    else await approveClassicalReference(ref);
    await done(action === "save" ? "Saved for review." : "Approved.");
  } catch (err) {
    button.disabled = false;
    showToast(classicalErrorText(err), "error");
  }
}

function handleClassicalChoice(event) {
  if (event.target.id !== "eaClassicalReference" || !classicalEntry()) return;
  state.classicalReference.draftOptionId = event.target.value;
  renderComposition();
  $("eaClassicalReference")?.focus({ preventScroll: true });
}

function qcPortalOverviewCardHtml() {
  const title = "QC Register entry";
  const id = "portalCardQc";
  if (qcEntryNotNeeded()) return portalCard({ id, title, state: "notneeded", openTab: "qc",
    rows: portalRow(true, "Classical product, regular shelf life", "Not needed"), body: note(QC_NOT_NEEDED_TEXT) });
  if (!workerApiAvailable()) return lockedCard({ id, title, text: LOCKED_TEXT.qc, button: "Check page" });
  const facts = portalFacts();
  const ready = !facts.qcDone && facts.studyApproved && facts.compositionDone;
  const rows = facts.qcDone
    ? portalRow(true, "The study is on the portal")
    : portalRow(facts.studyApproved, "Study approved") + portalRow(facts.compositionDone, "Composition on the portal");
  const naStudy = qcRegisterUi.cardStates(Number(state.selectedProductId))?.some((c) => c.label === "N/A");
  return portalCard({ id, title, state: facts.qcDone ? "done" : ready ? "next" : "waiting", rows, openTab: "qc",
    body: naStudy && shelfLifeAccessSought() ? note(QC_ACCESS_NEEDS_STUDY_TEXT) : "" });
}

function paintPortalCards() {
  const host = $("eaPortalCards");
  if (!host || !state.selectedProductId) return;
  const focused = host.contains(document.activeElement) ? document.activeElement.id : "";
  host.innerHTML = productDetailsPortalCardHtml() + compositionPortalExecutionHtml({ overview: true }) + qcPortalOverviewCardHtml();
  applyPermissionUi();
  if (focused) $(focused)?.focus({ preventScroll: true });
}

function renderReadiness() {
  const host = $("tab-readiness");
  const row = state.queueRow || {};
  const review = state.review || {};
  const evidence = state.evidence || {};
  const issueCount = openErrorOrBlockerCount(state.issues);
  const promoteArgs = {
    canEdit: canWrite(),
    productReviewStatus: review.review_status,
    compositionReviewComplete: row.composition_review_complete,
    verifiedLines: row.verified_lines ?? evidence.composition_lines_verified,
    compositionLines: row.composition_lines ?? evidence.composition_lines_total,
    openBlockers: row.open_blockers,
    errorOrBlockerIssueCount: issueCount,
    approvedFormulationPresent: evidence.approved_formulation_present,
    workflowRowVersion: row.workflow_row_version,
  };
  const promoteOk = canPromoteFormulation(promoteArgs);
  const showPromote = evidence.approved_formulation_present !== true;
  const showVerify = normalizeReviewStatus(review.review_status ?? row.review_status) !== "VERIFIED";
  // a classical product is approved on its book reference; no formulation is built from the recipe for it
  const classical = classicalEntry();
  const referenceDone = classical?.record?.review_status === "VERIFIED";
  const rows = (classical
    ? itemRow({ kind: referenceDone ? "ok" : "warn", label: "Book reference approved", state: referenceDone ? "Done" : "Waiting" })
    : itemRow({ kind: showPromote ? "warn" : "ok", label: "Official formulation saved", state: showPromote ? "Waiting" : "Done" }))
    + itemRow({ kind: showVerify ? "warn" : "ok", label: "Product approved", state: showVerify ? "Waiting" : "Done" });
  const info = docInfo("Final approval", "Nothing to press here. When the last item above is approved or uploaded, the system saves the official formulation and marks the product verified. It needs Product Details, every composition line, the QC Register and the approved product copy. Nothing is sent to the government portal.");
  // said as soon as it is known, not only once the composition is approved: the formulation cannot be saved without the link
  const unlinked = showPromote && !classical ? (state.lines || []).filter(isUnlinkedLine).map((line) => sourceFieldDisplay(line.raw_ingredient_name)) : [];
  const stuck = unlinked.length
    ? `<p class="disabled-reason" id="finalApprovalStuck">${unlinked.length} ingredient${unlinked.length === 1 ? " is" : "s are"} not linked to the ingredient list, so the official formulation cannot be saved: ${escapeHtml(unlinked.join(", "))}.</p>`
    : showPromote && promoteOk
      ? `<p class="disabled-reason" id="finalApprovalStuck">The composition is approved, but the official formulation could not be saved.</p>`
      : "";
  const focused = host.contains(document.activeElement) ? document.activeElement.id : "";
  host.innerHTML = `
    ${approvalCard({ id: "finalApprovalSection", title: "Final approval", info, step: "Done by the system when the cards above are complete", rows, fields: stuck, actions: "" })}
    <h3 class="ea-pcards-title">Portal entry</h3>
    <div class="ea-pcards" id="eaPortalCards"></div>`;
  paintPortalCards();
  applyPermissionUi();
  if (focused) $(focused)?.focus({ preventScroll: true });
}

function workspaceActionContext() {
  const lines = Array.isArray(state.lines) ? state.lines : [];
  const issues = Array.isArray(state.issues) ? state.issues : [];
  return {
    isApprover: state.myRoles?.is_approver === true,
    productId: state.selectedProductId,
    openIssues: issues.filter((issue) => !issue?.status || issue.status === "OPEN").length,
    unverifiedLines: lines.filter((line) => line?.review_status !== "VERIFIED").length,
    lineCount: lines.length,
  };
}

function applyWorkspaceChrome() {
  const panel = document.querySelector(`#workspacePanel [data-tab-panel="${state.tab}"]`);
  if (!panel) return;
  decorateWorkspace(panel, workspaceActionContext());
  placeTechnicalDrawer(panel, {
    isApprover: state.myRoles?.is_approver === true,
    cacheName: null,
  });
}

function renderSignedInRole() {
  const node = $("signedInRole");
  if (!node) return;
  const full = signedInRoleLabel(state.myRoles);
  const label = $("signedInRoleLabel");
  if (label) label.textContent = full.replace(/^Signed in as /, "");
  node.title = full;
  node.setAttribute("aria-label", full);
}

function showWorklistMode(on) {
  const home = $("worklistHome");
  const loading = $("worklistLoading");
  const fallback = $("worklistFallback");
  const oldControls = $("legacyQueueControls");
  const oldTable = $("queueTableWrap");
  if (home) home.hidden = !on;
  if (loading) loading.hidden = true;
  if (fallback) fallback.hidden = on || state.worklistError !== true;
  if (oldControls) oldControls.hidden = on;
  if (oldTable) oldTable.hidden = on;
}

function readWorklistQueue() {
  try {
    const saved = localStorage.getItem(WORKLIST_TAB_KEY);
    return WORKLIST_QUEUES.some((item) => item.id === saved) ? saved : "TO_VERIFY";
  } catch {
    return "TO_VERIFY";
  }
}

function rememberWorklistQueue(queue) {
  try {
    localStorage.setItem(WORKLIST_TAB_KEY, queue);
  } catch {
    /* the queue still works for this visit */
  }
}

let worklistSearchTimer = 0;

function optionListHtml(choices, selected) {
  return choices.map((choice) => {
    const value = String(choice.value).replace(/"/g, "&quot;");
    const label = String(choice.label).replace(/</g, "&lt;");
    const on = choice.value === selected ? " selected" : "";
    return `<option value="${value}"${on}>${label}</option>`;
  }).join("");
}

function filteredWorklist() {
  return filterWorklistRows(state.worklist || [], {
    queue: state.worklistQueue,
    category: state.worklistCategory,
    subcategory: state.worklistSubcategory,
    group: state.worklistGroup,
    blockedOnly: state.worklistBlocked === true,
    query: state.worklistQuery,
  });
}

function queueWorklistRows() {
  return (state.worklist || []).filter((row) => row.queue === state.worklistQueue);
}

function setLevelSelect(select, rows, level, selected) {
  if (!select) return selected || "all";
  const choices = worklistLevelChoices(rows, level);
  let value = selected || "all";
  if (!choices.some((choice) => choice.value === value)) value = "all";
  select.innerHTML = optionListHtml(choices, value);
  select.value = value;
  return value;
}

function syncWorklistFilterControls() {
  const rows = queueWorklistRows();
  const category = setLevelSelect($("worklistCategory"), rows, "category", state.worklistCategory);
  const subcategory = setLevelSelect(
    $("worklistSubcategory"),
    filterWorklistRows(rows, { category }),
    "subcategory",
    state.worklistSubcategory,
  );
  const group = setLevelSelect(
    $("worklistGroup"),
    filterWorklistRows(rows, { category, subcategory }),
    "group",
    state.worklistGroup,
  );
  state.worklistCategory = category;
  state.worklistSubcategory = subcategory;
  state.worklistGroup = group;
  const blocked = $("worklistBlocked");
  if (blocked) blocked.checked = state.worklistBlocked === true;
  const dot = $("worklistFilterDot");
  if (dot) {
    dot.hidden = !worklistFiltersActive({
      category,
      subcategory,
      group,
      blockedOnly: state.worklistBlocked,
    });
  }
  const clear = $("worklistSearchClear");
  if (clear) clear.hidden = !safeText(state.worklistQuery);
  syncWorklistFilteredCount(filterWorklistRows(rows, {
    category: state.worklistCategory,
    subcategory: state.worklistSubcategory,
    group: state.worklistGroup,
    blockedOnly: state.worklistBlocked === true,
    query: state.worklistQuery,
  }).length);
}

function syncWorklistFilteredCount(total) {
  const node = $("worklistFilteredCount");
  if (!node) return;
  const active = worklistFiltersActive({
    category: state.worklistCategory,
    subcategory: state.worklistSubcategory,
    group: state.worklistGroup,
    blockedOnly: state.worklistBlocked,
  }) || Boolean(safeText(state.worklistQuery));
  if (!active) {
    node.hidden = true;
    node.textContent = "";
    return;
  }
  const count = Number(total) || 0;
  node.hidden = false;
  node.textContent = `${count} ${count === 1 ? "product" : "products"}`;
}

function refreshChildClassificationDrafts() {
  const rows = queueWorklistRows();
  const category = $("worklistCategory")?.value || "all";
  const subcategory = setLevelSelect(
    $("worklistSubcategory"),
    filterWorklistRows(rows, { category }),
    "subcategory",
    $("worklistSubcategory")?.value || "all",
  );
  setLevelSelect(
    $("worklistGroup"),
    filterWorklistRows(rows, { category, subcategory }),
    "group",
    $("worklistGroup")?.value || "all",
  );
}

function worklistRowEls() {
  return Array.from(document.querySelectorAll("#worklistBody tr.queue-row[data-product-id]"));
}

function applyWorklistRoving() {
  const rows = worklistRowEls();
  if (!rows.length) return null;
  const wanted = String(state.worklistFocusedId || "");
  const active = rows.find((row) => String(row.dataset.productId) === wanted) || rows[0];
  rows.forEach((row) => {
    const on = row === active;
    row.tabIndex = on ? 0 : -1;
    row.classList.toggle("is-focused", on);
  });
  state.worklistFocusedId = active.dataset.productId;
  return active;
}

function focusWorklistRow(productId) {
  if (productId != null) state.worklistFocusedId = productId;
  const active = applyWorklistRoving();
  if (!active) return null;
  active.focus();
  active.scrollIntoView({ block: "nearest" });
  return active;
}

function saveWorklistScroll() {
  const wrap = $("worklistTableWrap");
  if (wrap) state.worklistScrollTop = wrap.scrollTop;
}

function restoreWorklistScroll() {
  const wrap = $("worklistTableWrap");
  if (!wrap) return;
  wrap.scrollTop = state.worklistScrollTop || 0;
}

function renderWorklist({ resetChunk = false, restoreScroll = false } = {}) {
  const rows = state.worklist || [];
  const tabs = $("worklistTabs");
  if (tabs) tabs.innerHTML = worklistTabsHtml(rows, state.worklistQueue);
  syncWorklistFilterControls();
  const filtered = filteredWorklist();
  if (resetChunk) {
    state.worklistRenderedCount = resetQueueRenderCount(filtered.length);
    state.worklistScrollTop = 0;
    const wrap = $("worklistTableWrap");
    if (wrap) wrap.scrollTop = 0;
  }
  if (state.worklistRenderedCount <= 0 && filtered.length) {
    state.worklistRenderedCount = resetQueueRenderCount(filtered.length);
  }
  if (state.worklistRenderedCount > filtered.length) state.worklistRenderedCount = filtered.length;
  const visible = visibleQueueRows(filtered, state.worklistRenderedCount);
  const body = $("worklistBody");
  if (!body) return;
  const markup = visible.length ? visible.map((row) => worklistRowHtml(row)).join("") : worklistEmptyHtml();
  const template = document.createElement("template");
  template.innerHTML = `<table><tbody>${markup}</tbody></table>`;
  const fragment = document.createDocumentFragment();
  const built = template.content.querySelector("tbody");
  while (built?.firstChild) fragment.append(built.firstChild);
  body.replaceChildren(fragment);
  applyWorklistRoving();
  if (restoreScroll) requestAnimationFrame(() => restoreWorklistScroll());
}

function appendWorklistChunk({ force = false } = {}) {
  if (isProductMode()) return false;
  const wrap = $("worklistTableWrap");
  const body = $("worklistBody");
  if (!wrap || !body) return false;
  const filtered = filteredWorklist();
  if (state.worklistRenderedCount >= filtered.length) return false;
  if (
    !force &&
    !shouldAppendQueueChunk({
      scrollTop: wrap.scrollTop,
      clientHeight: wrap.clientHeight,
      scrollHeight: wrap.scrollHeight,
    })
  ) {
    return false;
  }
  const next = nextQueueRenderCount(state.worklistRenderedCount, filtered.length);
  const extra = filtered.slice(state.worklistRenderedCount, next);
  if (!extra.length) return false;
  const template = document.createElement("template");
  template.innerHTML = `<table><tbody>${extra.map((row) => worklistRowHtml(row)).join("")}</tbody></table>`;
  const fragment = document.createDocumentFragment();
  const built = template.content.querySelector("tbody");
  while (built?.firstChild) fragment.append(built.firstChild);
  body.append(fragment);
  state.worklistRenderedCount = next;
  applyWorklistRoving();
  return true;
}

function placeWorklistFilterPopover() {
  const drawer = $("worklistFilterDrawer");
  const button = $("worklistFilterBtn");
  if (!drawer || !button) return;
  const rect = button.getBoundingClientRect();
  const margin = 8;
  const width = Math.min(320, window.innerWidth - margin * 2);
  let left = rect.left;
  if (left + width > window.innerWidth - margin) left = window.innerWidth - margin - width;
  if (left < margin) left = margin;
  let top = rect.bottom + 6;
  drawer.style.width = `${Math.round(width)}px`;
  drawer.style.left = `${Math.round(left)}px`;
  drawer.style.top = `${Math.round(top)}px`;
  const height = drawer.getBoundingClientRect().height;
  if (top + height > window.innerHeight - margin && rect.top - 6 - height >= margin) {
    drawer.style.top = `${Math.round(rect.top - 6 - height)}px`;
  }
}

function setWorklistFiltersOpen(open) {
  const drawer = $("worklistFilterDrawer");
  const button = $("worklistFilterBtn");
  const home = $("worklistHome");
  if (!drawer || !button) return;
  const wasOpen = drawer.hidden !== true;
  if (setWorklistFiltersOpen.onKey) {
    document.removeEventListener("keydown", setWorklistFiltersOpen.onKey, true);
    setWorklistFiltersOpen.onKey = null;
  }
  if (setWorklistFiltersOpen.onPointer) {
    document.removeEventListener("pointerdown", setWorklistFiltersOpen.onPointer, true);
    setWorklistFiltersOpen.onPointer = null;
  }
  drawer.hidden = !open;
  button.setAttribute("aria-expanded", open ? "true" : "false");
  if (!open) {
    drawer.style.top = "";
    drawer.style.left = "";
    drawer.style.width = "";
    const table = $("worklistTableWrap");
    if (home && table && drawer.parentElement !== home) home.insertBefore(drawer, table);
    syncWorklistFilterControls();
    if (wasOpen) button.focus();
    return;
  }
  document.body.append(drawer);
  placeWorklistFilterPopover();
  const onKey = (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setWorklistFiltersOpen(false);
      return;
    }
    trapModalTab(event, "worklistFilterDrawer");
  };
  const onPointer = (event) => {
    if (drawer.contains(event.target) || button.contains(event.target)) return;
    setWorklistFiltersOpen(false);
  };
  setWorklistFiltersOpen.onKey = onKey;
  setWorklistFiltersOpen.onPointer = onPointer;
  document.addEventListener("keydown", onKey, true);
  document.addEventListener("pointerdown", onPointer, true);
  $("worklistCategory")?.focus();
}

function closeWorklistModal({ restoreFocus = true } = {}) {
  if (openWorklistModal.onKey) document.removeEventListener("keydown", openWorklistModal.onKey, true);
  const backdrop = $("worklistModalBackdrop");
  const productId = backdrop?.dataset.productId;
  backdrop?.remove();
  if (restoreFocus && productId) focusWorklistRow(productId);
}

function openWorklistModal(productId) {
  const row = (state.worklist || []).find((item) => Number(item.product_id) === Number(productId));
  if (!row || $("worklistModalBackdrop")) return;
  state.worklistFocusedId = productId;
  const roles = {
    ...(state.myRoles || {}),
    selfApproval: String(row.last_changed_by || "") !== "" && String(row.last_changed_by) === String(state.myRoles?.user_id || ""),
  };
  const decision = nextActionDecision(row, roles);
  const backdrop = document.createElement("div");
  backdrop.id = "worklistModalBackdrop";
  backdrop.className = "sasv-modal-backdrop";
  backdrop.dataset.productId = String(row.product_id);
  const dialog = document.createElement("div");
  dialog.id = "worklistModalDialog";
  dialog.className = "sasv-modal";
  dialog.setAttribute("role", "dialog");
  dialog.setAttribute("aria-modal", "true");
  dialog.setAttribute("aria-labelledby", "worklistModalTitle");
  dialog.tabIndex = -1;
  const header = document.createElement("div");
  header.className = "sasv-modal__header";
  const title = document.createElement("h2");
  title.id = "worklistModalTitle";
  title.className = "sasv-modal__title";
  const name = document.createElement("span");
  name.textContent = row.product_name || "Product";
  const id = document.createElement("span");
  id.className = "worklist-modal-id muted-note";
  id.textContent = row.product_id == null ? "" : String(row.product_id);
  title.append(name, id);
  header.append(title);
  const body = document.createElement("div");
  body.className = "sasv-modal__body";
  body.innerHTML = worklistModalHtml(row, roles);
  const footer = document.createElement("div");
  footer.className = "sasv-modal__footer";
  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.id = "worklistModalClose";
  closeBtn.className = "icon-btn with-label";
  closeBtn.textContent = "Close";
  const primary = document.createElement("button");
  primary.type = "button";
  primary.id = "worklistModalPrimary";
  primary.className = "icon-btn with-label primary";
  primary.textContent = decision.buttonLabel || "View";
  footer.append(closeBtn, primary);
  dialog.append(header, body, footer);
  backdrop.append(dialog);
  document.body.append(backdrop);
  setActionState(primary, decision);
  const stage = workspaceTabForStage(row.next_stage);
  const close = () => closeWorklistModal();
  backdrop.addEventListener("click", (event) => {
    if (event.target === backdrop) close();
  });
  closeBtn.addEventListener("click", close);
  primary.addEventListener("click", () => {
    if (primary.disabled) return;
    closeWorklistModal({ restoreFocus: false });
    void openWorklistProduct(row.product_id, stage).catch(toastError);
  });
  const onKey = (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    trapModalTab(event, "worklistModalDialog");
  };
  openWorklistModal.onKey = onKey;
  document.addEventListener("keydown", onKey, true);
  dialog.focus();
}

function compositionModalFilteredIds() {
  const available = new Set(state.lines.map((row) => String(row.source_composition_line_id)));
  const retained = state.compositionModalOrder.filter((id) => available.has(String(id)));
  return retained.length ? retained : compositionFilteredLines().map((row) => String(row.source_composition_line_id));
}

function compositionModalNavigation(lineId) {
  const ids = compositionModalFilteredIds();
  const index = ids.indexOf(String(lineId));
  const nextReview = ids.slice(Math.max(0, index + 1)).find((id) => {
    const row = state.lines.find((item) => idsEqual(item.source_composition_line_id, id));
    return row && !isVerifiedStatus(row.review_status);
  }) || null;
  return {
    previous: index > 0 ? ids[index - 1] : null,
    next: index >= 0 && index < ids.length - 1 ? ids[index + 1] : null,
    nextReview,
  };
}

const productReferences = { productId: null, records: [], lines: [] };

function productReferenceText(record) {
  const book = record?.publication_details || {};
  const cite = [book.text_name, record?.pn ? `page ${record.pn}` : "", record?.chapter].map(safeText).filter(Boolean).join(", ");
  const imprint = [book.publisher, book.year_of_publication, book.commentator ? `commentary: ${book.commentator}` : ""].map(safeText).filter(Boolean).join(" \u00b7 ");
  return { cite, imprint };
}

function fillLineReferenceDetail() {
  const detail = document.querySelector("#compositionLineModalBody [data-ref-detail]");
  if (!detail || !idsEqual(productReferences.productId, state.selectedProductId)) return;
  const line = productReferences.lines.find((item) => idsEqual(item.line_id, detail.dataset.refDetail));
  const text = lineReferenceDetail(line);
  detail.textContent = text ? `, ${text}` : "";
}

function fillReferenceRecord() {
  fillLineReferenceDetail();
  const host = document.querySelector("#compositionLineModalBody [data-ref-record]");
  if (!host) return;
  const label = document.querySelector("#compositionLineModalBody [data-ref-record-label]");
  const records = idsEqual(productReferences.productId, state.selectedProductId) ? productReferences.records : [];
  host.hidden = !records.length;
  if (label) label.hidden = !records.length;
  host.innerHTML = records
    .map((record) => {
      const { cite, imprint } = productReferenceText(record);
      return `<span title="${escapeHtml(imprint)}">${escapeHtml(cite)}</span>`;
    })
    .join("<br>");
}

async function loadProductReferences() {
  const productId = state.selectedProductId;
  if (idsEqual(productReferences.productId, productId)) return;
  productReferences.productId = productId;
  productReferences.records = [];
  productReferences.lines = [];
  try {
    productReferences.records = await fetchProductReferenceRecords(productId);
  } catch (err) {
    console.warn("[eaushadhi] product reference record unavailable", err);
  }
  try {
    productReferences.lines = (await fetchLineReferenceData(productId))?.lines || [];
  } catch (err) {
    console.warn("[eaushadhi] line reference details unavailable", err);
  }
  fillReferenceRecord();
}

function refreshCompositionLineModal(lineId, { focus = false, focusNext = false } = {}) {
  const id = String(lineId || state.compositionModalLineId || "");
  // the card is drawn from a copy kept from the last full draw, so redraw first if a save has changed the line since
  if (state.compositionCardsStale) {
    state.compositionCardsStale = false;
    renderComposition({ preserveModal: false });
  }
  const dialog = $("compositionLineModalDialog");
  const body = $("compositionLineModalBody");
  const row = state.lines.find((item) => idsEqual(item.source_composition_line_id, id));
  const html = state.compositionLineHtml.get(id);
  if (!dialog || !body || !row || !html) {
    if (dialog) closeCompositionLineModalNow({ restoreFocus: true });
    return false;
  }
  state.compositionModalLineId = id;
  $("compositionLineModalTitle").textContent = `Line ${displayText(row.source_row_no)} - ${sourceFieldDisplay(row.raw_ingredient_name)}`;
  const modalIssues = issuesForLine(state.issues, id);
  const topIssue = modalIssues.slice().sort((a, b) => severityRank(b.severity) - severityRank(a.severity))[0];
  const summary = $("compositionLineModalSummary");
  if (summary) {
    const botanical = sourceFieldDisplay(row.raw_scientific_name);
    const facts = [botanical, sourceFieldDisplay(row.raw_part_used), formatRawQuantityDisplay(row.raw_quantity_text, row.raw_unit_text)]
      .filter((value) => value && value !== "-")
      .join(" \u00b7 ");
    summary.innerHTML = `<p class="composition-line-facts" title="${escapeHtml(facts)}">${escapeHtml(facts)}</p><div class="composition-line-summary-chips"><span class="status-chip composition-line-summary-review ${escapeHtml(reviewStatusChipClass(row.review_status))}">${escapeHtml(compositionReviewLabel(row.review_status))}</span>${topIssue ? chip(severityRank(topIssue.severity) >= 2 ? "danger" : "warning", severityLabel(topIssue.severity)) : ""}</div>`;
  }
  body.innerHTML = html;
  body.querySelectorAll("select").forEach(searchableSelect);
  void fillLinkCard(id);
  fillReferenceRecord();
  void loadProductReferences();
  const saveStatusHost = $("compositionLineModalSaveStatus");
  const saveStatus = document.getElementById(`line-save-${id}`);
  if (saveStatusHost) {
    saveStatusHost.replaceChildren();
    if (saveStatus) saveStatusHost.append(saveStatus);
  }
  const messageHost = $("compositionLineModalMessage");
  const messageSource = body.querySelector(".line-footer-message-source");
  if (messageHost) {
    messageHost.replaceChildren();
    if (messageSource) messageHost.append(...messageSource.childNodes);
    syncCompositionLineFooterMessage();
  }
  messageSource?.remove();
  const nav = compositionModalNavigation(id);
  const previous = $("compositionLineModalPrevious");
  const next = $("compositionLineModalNext");
  previous.disabled = !nav.previous;
  previous.dataset.targetLineId = nav.previous || "";
  next.disabled = !nav.next;
  next.dataset.targetLineId = nav.next || "";
  const order = state.compositionModalOrder || [];
  const at = order.findIndex((lineId) => idsEqual(lineId, id));
  const position = $("compositionLineModalPosition");
  if (position) position.textContent = at >= 0 ? `${at + 1} of ${order.length}` : "";
  applyPermissionUi();
  syncLineVerifyUi(id);
  markOpenCompositionRow();
  if (focusNext) requestAnimationFrame(() => next.focus());
  else if (focus) requestAnimationFrame(() => dialog.focus());
  return true;
}

/** The line panel sits beside the list on wide screens and takes over the tab below 1000px. */
function placeCompositionLinePanel() {
  const open = Boolean($("compositionLineModalBackdrop"));
  const full = open && window.matchMedia("(max-width: 999px)").matches;
  document.body.classList.toggle("ea-line-panel-open", open);
  document.body.classList.toggle("ea-line-panel-full", full);
  for (const id of ["compositionFilters", "workspaceScroll"]) if ($(id)) $(id).inert = full;
  if (!open) return;
  const top = $("compositionFilters")?.getBoundingClientRect().top || 0;
  const scroll = $("workspaceScroll");
  const side = scroll ? parseFloat(getComputedStyle(scroll).paddingRight) || 0 : 0;
  const foot = $("compositionTableScroll")?.getBoundingClientRect().bottom;
  const style = document.body.style;
  style.setProperty("--ea-line-top", `${Math.max(0, Math.round(top))}px`);
  style.setProperty("--ea-line-side", `${Math.round(side)}px`);
  style.setProperty("--ea-line-foot", `${Math.max(0, Math.round(foot ? window.innerHeight - foot : side))}px`);
  const close = $("compositionLineModalClose");
  if (close) {
    close.innerHTML = full ? "&lsaquo; Back to lines" : "&times;";
    close.setAttribute("aria-label", full ? "Back to lines" : "Close");
  }
}

function markOpenCompositionRow() {
  for (const row of visibleCompositionRows()) {
    row.classList.toggle("is-open", idsEqual(row.dataset.lineId, state.compositionModalLineId));
  }
}

function closeCompositionLineModalNow({ restoreFocus = true } = {}) {
  const returnId = state.compositionModalReturnFocusId || state.compositionModalLineId;
  $("compositionLineModalBackdrop")?.remove();
  state.compositionModalLineId = null;
  placeCompositionLinePanel();
  markOpenCompositionRow();
  state.compositionModalReturnFocusId = null;
  state.compositionModalOrder = [];
  if (restoreFocus && returnId) focusCompositionRow(returnId);
}

async function settleCompositionModalLine(lineId) {
  const id = String(lineId || "");
  if (!id) return true;
  if (flushDebounced(autosaveTimers, `line:${id}`)) await autosaveLine(id);
  await waitLineIdle(id);
  const draft = state.lineDrafts.get(id);
  const baseline = state.lineBaselines.get(id);
  if (!lineDirty(draft, baseline)) return true;
  const leave = await openQcConfirm({
    title: "Unsaved review edits",
    message: "You have unsaved review edits. Discard them?",
    okLabel: "Leave without saving",
    cancelLabel: "Stay",
    returnFocus: $("compositionLineModalDialog"),
    idPrefix: "leaveCompositionLineConfirm",
  });
  if (!leave) return false;
  if (baseline) state.lineDrafts.set(id, { ...baseline });
  return true;
}

async function requestCloseCompositionLineModal() {
  const id = state.compositionModalLineId;
  if (!(await settleCompositionModalLine(id))) return false;
  const returnId = state.compositionModalReturnFocusId || id;
  closeCompositionLineModalNow({ restoreFocus: false });
  renderComposition();
  if (returnId) focusCompositionRow(returnId, { scroll: false });
  return true;
}

async function navigateCompositionLineModal(targetLineId) {
  const current = state.compositionModalLineId;
  if (!targetLineId || !(await settleCompositionModalLine(current))) return false;
  state.compositionModalReturnFocusId = String(targetLineId);
  return refreshCompositionLineModal(String(targetLineId), { focus: true });
}

function openCompositionLineModal(lineId, returnFocus) {
  const id = String(lineId || "");
  if (!state.compositionLineHtml.has(id)) return;
  if ($("compositionLineModalBackdrop")) {
    // Another card was picked while the panel is open: settle the current line first, as Previous/Next do.
    state.compositionModalOrder = compositionFilteredLines().map((row) => String(row.source_composition_line_id));
    if (idsEqual(id, state.compositionModalLineId)) refreshCompositionLineModal(id, { focus: true });
    else void navigateCompositionLineModal(id);
    return;
  }
  state.compositionModalLineId = id;
  state.compositionModalReturnFocusId = String(returnFocus?.dataset?.lineId || id);
  state.compositionModalOrder = compositionFilteredLines().map((row) => String(row.source_composition_line_id));
  const backdrop = document.createElement("div");
  backdrop.id = "compositionLineModalBackdrop";
  backdrop.className = "sasv-modal-backdrop";
  const dialog = document.createElement("div");
  dialog.id = "compositionLineModalDialog";
  dialog.className = "sasv-modal sasv-modal--lg composition-line-modal";
  dialog.setAttribute("role", "dialog");
  dialog.setAttribute("aria-modal", "false");
  dialog.setAttribute("aria-labelledby", "compositionLineModalTitle");
  dialog.tabIndex = -1;
  dialog.innerHTML = `<div class="sasv-modal__header composition-line-modal-header"><div class="composition-line-modal-heading"><h2 id="compositionLineModalTitle" class="sasv-modal__title"></h2><div id="compositionLineModalSummary" class="composition-line-summary"></div></div><button type="button" id="compositionLineModalClose" class="sasv-modal__close" aria-label="Close">&times;</button></div>
    <div id="compositionLineModalBody" class="sasv-modal__body"></div>
    <div class="sasv-modal__footer composition-line-modal-nav">
      <div id="compositionLineModalSaveStatus" class="composition-line-footer-status"></div>
      <div id="compositionLineModalMessage" class="composition-line-footer-message" hidden></div>
      <div id="compositionLineModalNavigation" class="composition-line-footer-navigation">
        <button type="button" id="compositionLineModalPrevious" class="ea-pager-btn" aria-label="Previous line">&lsaquo; Previous</button>
        <span id="compositionLineModalPosition" class="ea-pager-position" aria-live="polite"></span>
        <button type="button" id="compositionLineModalNext" class="ea-pager-btn" aria-label="Next line">Next &rsaquo;</button>
      </div>
    </div>`;
  backdrop.append(dialog);
  document.body.append(backdrop);
  $("compositionLineModalClose").addEventListener("click", () => void requestCloseCompositionLineModal());
  ["compositionLineModalPrevious", "compositionLineModalNext"].forEach((buttonId) => {
    $(buttonId).addEventListener("click", (event) => {
      const target = event.currentTarget.dataset.targetLineId;
      if (target) void navigateCompositionLineModal(target);
    });
  });
  $("compositionLineModalBody").addEventListener("change", handleCompositionLineChange);
  $("compositionLineModalBody").addEventListener("input", handleCompositionLineInput);
  $("compositionLineModalBody").addEventListener("focusout", handleCompositionLineFocusout);
  $("compositionLineModalBody").addEventListener("click", handleCompositionLineClick);
  placeCompositionLinePanel();
  refreshCompositionLineModal(id, { focus: true });
}

async function loadMyRoles() {
  try {
    const roles = await fetchMyRoles();
    state.myRoles = {
      user_id: roles?.user_id || null,
      is_verifier: roles?.is_verifier === true,
      is_approver: roles?.is_approver === true,
      can_edit: roles?.can_edit === true,
    };
  } catch {
    state.myRoles = { ...ROLE_FALLBACK };
  }
  renderSignedInRole();
}

function isProductDetailsEntryProduct(productId) {
  return Number(productId) > 0;
}

function selectedEntryProductName() {
  return safeText(state.queueRow?.product_name) || `Product ${state.selectedProductId}`;
}

async function loadReviewHome() {
  state.worklistQueue = readWorklistQueue();
  await loadMyRoles();
  let worklistError = null;
  try {
    state.worklist = (await fetchWorklist()).map((row) => normalizeWorklistRow(row));
  } catch (error) {
    worklistError = error;
    state.worklist = null;
  }
  try {
    state.catalogs = await loadSessionCatalogs();
  } catch (error) {
    if (!worklistError) throw error;
  }
  renderLenses();
  if (worklistError) {
    state.worklistError = true;
    showWorklistMode(false);
    try {
      state.queue = await fetchProductQueue();
      renderQueue({ resetChunk: true });
    } catch (error) {
      toastError(error);
      setStatus(error.message || "Failed to load the product queue.", "error");
    }
    return;
  }
  state.worklistError = false;
  showWorklistMode(true);
  renderWorklist({ resetChunk: true });
}

async function ensureProductQueue() {
  if (Array.isArray(state.queue) && state.queue.length) return;
  try {
    state.queue = await fetchProductQueue();
  } catch {
    state.queue = state.queue || [];
  }
}

async function openWorklistProduct(productId, stage) {
  saveWorklistScroll();
  await ensureProductQueue();
  await openProduct(productId);
  if (Number(state.selectedProductId) !== Number(productId)) return;
  selectWorkflowTab(workspaceTabForStage(stage));
}

function renderActiveTab() {
  const tab = state.tab;
  document.querySelectorAll("[data-tab-panel]").forEach((panel) => {
    panel.hidden = !(panel.dataset.tabPanel === tab || (tab === "details" && panel.dataset.tabPanel === "actions"));
  });
  renderWorkflowNav();
  const filters = $("compositionFilters");
  if (filters) filters.hidden = tab !== "composition";
  if (tab !== "composition" && $("compositionFilterDrawer")?.hidden === false) setCompositionFiltersOpen(false, { restoreFocus: false });
  if (tab === "composition") renderCompositionFilterLenses();
  if (tab === "overview") { renderOverview(); renderReadiness(); }
  else if (tab === "details") { renderDetails(); renderActions(); }
  else if (tab === "composition") renderComposition();
  else if (tab === "qc") renderQc();
  else if (tab === "evidence") renderEvidence();
  programme?.paintWorkspace();
  applyWorkspaceChrome();
}

function selectWorkflowTab(next, { focusTab = false } = {}) {
  if (next === "history" || next === "readiness") next = "overview"; // both tabs are retired; their actions sit on Overview
  if (next !== "qc" && !WORKSPACE_TABS.includes(next)) return;
  if (next !== "composition" && state.compositionModalLineId) {
    void requestCloseCompositionLineModal().then((closed) => { if (closed) selectWorkflowTab(next, { focusTab }); });
    return;
  }
  if (state.tab === "details") {
    syncDetailsDraftFromForm();
    syncClassificationDraftFromForm();
    syncPortalTextDraftFromForm();
    void flushDetailsAutosave();
    void flushClassificationAutosave();
  }
  if (state.tab === "composition") void flushAllLineAutosaves();
  if (state.tab === "details") void flushActionsAutosave();
  const toActions = next === "actions";
  if (toActions) next = "details";
  state.tab = next;
  renderActiveTab();
  syncProductLock();
  if (toActions) $("tab-actions")?.scrollIntoView?.({ block: "start" });
  if (focusTab) {
    $("workspaceTabs")?.querySelector(`[data-tab="${next}"]`)?.focus();
  }
}

function placeCompositionFilterPopover() {
  const drawer = $("compositionFilterDrawer");
  const button = $("compositionFilterBtn");
  if (!drawer || !button) return;
  const rect = button.getBoundingClientRect();
  const margin = 8;
  const width = Math.min(320, window.innerWidth - margin * 2);
  const left = Math.max(margin, Math.min(rect.left, window.innerWidth - width - margin));
  const top = rect.bottom + 6;
  drawer.style.width = `${Math.round(width)}px`;
  drawer.style.left = `${Math.round(left)}px`;
  drawer.style.top = `${Math.round(top)}px`;
  const height = drawer.getBoundingClientRect().height;
  if (top + height > window.innerHeight - margin && rect.top - 6 - height >= margin) {
    drawer.style.top = `${Math.round(rect.top - 6 - height)}px`;
  }
}

function setCompositionFiltersOpen(open, { restoreFocus = true } = {}) {
  const drawer = $("compositionFilterDrawer");
  const button = $("compositionFilterBtn");
  if (!drawer || !button) return;
  if (setCompositionFiltersOpen.onKey) document.removeEventListener("keydown", setCompositionFiltersOpen.onKey, true);
  if (setCompositionFiltersOpen.onPointer) document.removeEventListener("pointerdown", setCompositionFiltersOpen.onPointer, true);
  setCompositionFiltersOpen.onKey = null;
  setCompositionFiltersOpen.onPointer = null;
  if (!open) {
    drawer.hidden = true;
    button.setAttribute("aria-expanded", "false");
    if (restoreFocus) button.focus();
    return;
  }
  drawer.hidden = false;
  button.setAttribute("aria-expanded", "true");
  const sheet = window.matchMedia("(max-width: 640px)").matches;
  drawer.classList.toggle("is-sheet", sheet);
  if (sheet) drawer.removeAttribute("style");
  else placeCompositionFilterPopover();
  const onKey = (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      setCompositionFiltersOpen(false);
      return;
    }
    trapModalTab(event, "compositionFilterDrawer");
  };
  const onPointer = (event) => {
    if (drawer.contains(event.target) || button.contains(event.target)) return;
    setCompositionFiltersOpen(false);
  };
  setCompositionFiltersOpen.onKey = onKey;
  setCompositionFiltersOpen.onPointer = onPointer;
  document.addEventListener("keydown", onKey, true);
  document.addEventListener("pointerdown", onPointer, true);
  drawer.querySelector(".worklist-filter-panel")?.focus();
}

function applyCompositionFilterChange() {
  renderCompositionFilterLenses();
  renderComposition({ resetChunk: true });
  const scroll = $("compositionTableScroll");
  if (scroll) scroll.scrollTop = 0;
}

function clearCompositionFilters() {
  state.compositionView = {
    search: "",
    reviewLens: "all",
    attention: "all",
    renderedCount: QUEUE_RENDER_CHUNK,
    focusedLineId: null,
    scrollTop: 0,
  };
  applyCompositionFilterChange();
}

function syncDetailsDraftFromForm() {
  if (!state.detailsDraft) return;
  state.detailsDraft = {
    ...state.detailsDraft,
    permissionPurposeTermId: optionId($("fldPurpose")?.value),
    compositionTitle: $("fldTitle")?.value ?? "",
    diseasesConditions: $("fldDiseases")?.value ?? "",
    reviewNotes: $("fldReviewNotes")?.value ?? "",
  };
  syncDetailsVerifyUi();
}

function syncPortalFieldsDraftFromForm() {
  if (!state.portalFieldsDraft) return;
  state.portalFieldsDraft = {
    ...state.portalFieldsDraft,
    remarks: $("fldPortalRemarks")?.value ?? "",
    portalShelfmonthRoute: $("fldPortalShelfmonthRoute")?.value ?? "",
  };
  syncPortalFieldsUi();
}

function syncPortalTextDraftFromForm() {
  if (!state.portalTextDraft) return;
  const textEl = $("fldPortalDiseases");
  const reasonEl = $("fldPortalDiseasesReason");
  if (!textEl && !reasonEl) return;
  state.portalTextDraft = {
    ...state.portalTextDraft,
    editableText: textEl ? textEl.value : state.portalTextDraft.editableText,
    reason: reasonEl ? reasonEl.value : state.portalTextDraft.reason,
  };
  syncPortalTextUi();
}

function syncClassificationDraftFromForm() {
  if (!state.classificationDraft) return;
  const subtypeId = optionId($("fldClassSubtype")?.value);
  // Recover BLANK -> UNRESOLVED/OPTION from the operator's corrected form state.
  const subtypeMode = resolveClassificationSubtypeMode({
    subtypeMode: state.classificationDraft.subtypeMode,
    productSubtypeOptionId: subtypeId,
    preserveBlank: false,
  });
  state.classificationDraft = {
    ...state.classificationDraft,
    productTypeOptionId: optionId($("fldClassProductType")?.value),
    productCategoryOptionId: optionId($("fldClassCategory")?.value),
    productSubtypeOptionId: subtypeMode === "OPTION" ? subtypeId : null,
    subtypeMode,
    reviewNotes: $("fldClassNotes")?.value ?? "",
  };
  syncClassificationVerifyUi();
}

function applyWorkspacePayload(payload, { preserveDrafts = false } = {}) {
  state.review = payload.review;
  state.referenceMappings = payload.referenceMappings || [];
  state.lines = associateReferenceMappingsByLine(payload.lines, state.referenceMappings);
  // null = not known (the database reading is unavailable): then nothing is claimed either way
  state.unlinkedLineIds = Array.isArray(payload.unlinkedLines) ? new Set(payload.unlinkedLines.map((row) => String(row.source_composition_line_id))) : null;
  state.linkCache.clear();
  // A line cannot be approved until its ingredient is linked.
  for (const line of state.lines) line.ingredient_unlinked = isUnlinkedLine(line);
  state.actions = payload.actions || [];
  state.evidence = payload.evidence;
  state.issues = payload.issues || [];
  state.copy = payload.copy || null;
  state.classicalReference = payload.classicalReference || null;
  state.classification = payload.classification || null;
  state.dossierPortalFields = payload.dossierPortalFields || null;
  state.portalTextRow = payload.portalText || null;
  state.classificationOptions = payload.classificationOptions || {
    PRODUCT_TYPE: [],
    PRODUCT_CATEGORY: [],
    PRODUCT_SUBTYPE: [],
  };
  if (payload.copyContract?.error) {
    state.copyContract = null;
    state.copyContractError = userMessageForError(payload.copyContract.error) || EVIDENCE_CONTRACT_UNAVAILABLE;
  } else if (payload.copyContract) {
    state.copyContract = payload.copyContract;
    state.copyContractError = payload.copyContract.expected_file_name && payload.copyContract.expected_storage_path
      ? ""
      : EVIDENCE_CONTRACT_UNAVAILABLE;
    if (state.copyContractError) state.copyContract = null;
  }
  state.actionsReviewStatus = workingActionReviewStatus(state.actions);
  if (!preserveDrafts) {
    state.lineSaveStatus = new Map();
    state.detailsSaveStatus = "";
    state.portalFieldsSaveStatus = "";
    state.portalTextSaveStatus = "";
    state.classificationSaveStatus = "";
    state.actionsSaveStatus = "";
    state.copyPick = null;
    stabilityReportUi.reset();
    lineHalted.clear();
    detailsHalted = false;
    portalFieldsHalted = false;
    classificationHalted = false;
    actionsHalted = false;
  }
  const freshDetails = detailsDraftFromReview(state.review);
  if (preserveDrafts && state.detailsDraft && detailsDirty(state.detailsDraft, state.detailsBaseline)) {
    state.detailsDraft = { ...state.detailsDraft, rowVersion: freshDetails.rowVersion };
  } else {
    state.detailsDraft = freshDetails;
  }
  state.detailsBaseline = freshDetails;

  const freshPortalFields = portalFieldsDraftFromRow(state.dossierPortalFields);
  if (
    preserveDrafts &&
    state.portalFieldsDraft &&
    portalFieldsDirty(state.portalFieldsDraft, state.portalFieldsBaseline)
  ) {
    state.portalFieldsDraft = {
      ...state.portalFieldsDraft,
      rowVersion: freshPortalFields.rowVersion,
    };
  } else {
    state.portalFieldsDraft = freshPortalFields;
  }
  state.portalFieldsBaseline = freshPortalFields;

  const freshPortalText = newPortalTextDraft(state.portalTextRow);
  if (preserveDrafts && portalTextDirty(state.portalTextDraft, state.portalTextRow)) {
    state.portalTextDraft = {
      ...state.portalTextDraft,
      ...freshPortalText,
      editableText: state.portalTextDraft.editableText,
      reason: state.portalTextDraft.reason,
    };
  } else {
    state.portalTextDraft = freshPortalText;
  }

  const freshClassification = classificationDraftFromReview(state.classification);
  if (
    preserveDrafts &&
    state.classificationDraft &&
    classificationDirty(state.classificationDraft, state.classificationBaseline)
  ) {
    state.classificationDraft = {
      ...state.classificationDraft,
      rowVersion: freshClassification.rowVersion,
      reviewStatus: freshClassification.reviewStatus,
    };
  } else {
    state.classificationDraft = freshClassification;
  }
  state.classificationBaseline = freshClassification;

  const nextDrafts = new Map();
  const nextBaselines = new Map();
  for (const row of state.lines) {
    const id = optionId(row.source_composition_line_id);
    const fresh = lineDraftFromRow(row);
    nextBaselines.set(id, fresh);
    // Carry over only real unsaved edits: an untouched draft (pre-filled note included) takes the fresh values.
    if (preserveDrafts && lineDirty(state.lineDrafts.get(id), state.lineBaselines.get(id))) {
      const merged = mergePreservedLineDraft(row, state.lineDrafts.get(id));
      nextDrafts.set(id, merged.draft);
      if (merged.preserved) state.preservedAfterStale = true;
    } else {
      nextDrafts.set(id, fresh);
    }
  }
  state.lineDrafts = nextDrafts;
  state.lineBaselines = nextBaselines;

  const freshActions = actionsDraftFromRows(state.actions);
  if (preserveDrafts && actionsDirty(state.actionsDraft, state.actionsBaseline)) {
    state.actionsDraft = [...state.actionsDraft];
  } else {
    state.actionsDraft = freshActions;
  }
  state.actionsBaseline = freshActions;
  $("staleBanner").hidden = !state.preservedAfterStale;
}

async function refreshQueue({ silent = false } = {}) {
  const rows = await fetchProductQueue();
  state.queue = rows;
  if (state.selectedProductId) {
    state.queueRow = findQueueRow(state.queue, state.selectedProductId);
  }
  renderLenses();
  if (!isProductMode()) renderQueue();
  if (isProductMode()) renderProductHeader();
  if (!silent) setStatus("");
}

async function openProduct(productId, returnFocus = null) {
  if (state.selectedProductId && !idsEqual(state.selectedProductId, productId)) {
    if (!(await confirmLeaveDirty(returnFocus != null ? returnFocus : "backToQueueBtn"))) return;
    await flushDetailsAutosave();
    await flushClassificationAutosave();
    await flushAllLineAutosaves();
    await flushActionsAutosave();
  }
  saveQueueScroll();
  state.queueView.focusedProductId = productId;
  state.queueView.openedProductId = productId;
  state.compositionView = {
    search: "",
    reviewLens: "all",
    attention: "all",
    renderedCount: QUEUE_RENDER_CHUNK,
    focusedLineId: null,
    scrollTop: 0,
  };
  const gen = ++state.loadGen;
  state.busy = true;
  setStatus("Loading product review workspace...");
  try {
    const [payload, stageReview] = await Promise.all([
      loadProductWorkspace(productId),
      loadStageReview(productId),
    ]);
    if (gen !== state.loadGen) return;
    if (!idsEqual(state.selectedProductId, productId)) {
      qcPortalPanel.reset();
      state.workerCompositionPreview = null;
      state.workerProductDetailsPreview = null;
      state.workerProductDetailsResult = null;
      state.workerReconcileResult = null;
      state.workerRebaseResult = null;
      state.workerExactOneRecoveryResult = null;
    }
    applyStageReviewResult(stageReview);
    state.selectedProductId = Number(productId);
    state.worklistRow = (state.worklist || []).find((row) => Number(row.product_id) === Number(productId)) || null;
    state.queueRow = findQueueRow(state.queue, productId);
    state.tab = "overview";
    await loadPortalStatus(productId);
    if (gen !== state.loadGen) return;
    state.preservedAfterStale = false;
    state.promoteNotes = "";
    state.promoteNotesOrigin = "unset";
    state.verifyNotes = "";
    state.verifyNotesOrigin = "unset";
    applyWorkspacePayload(payload, { preserveDrafts: false });
    applyPromoteNotesIfNeeded();
    applyVerifyNotesIfNeeded();
    await syncCopyContractAfterWorkspace();
    setAppMode("product");
    renderProductHeader();
    renderActiveTab();
    setStatus("");
    void programme?.onProductOpened(productId);
    // the Overview's QC Register list reads the same data as the tab
    if (qcRegisterUi.state.productId === Number(productId)) void qcRegisterUi.reload();
    else qcRegisterUi.mount(Number(productId));
  } catch (err) {
    toastError(err);
    setStatus(err.message || "Failed to load product.", "error");
  } finally {
    state.busy = false;
    syncWorkerToolbarUi();
  }
}

async function reloadSelected({
  preserveDrafts = false,
  restoreComposition = false,
  focusLineId = null,
  focusControl = null,
} = {}) {
  if (!state.selectedProductId) return;
  const scroll = restoreComposition ? $("workspaceScroll")?.scrollTop : null;
  const compositionScroll = restoreComposition ? ($("compositionTableScroll")?.scrollTop ?? state.compositionView.scrollTop ?? 0) : null;
  const gen = ++state.loadGen;
  const [payload, stageReview] = await Promise.all([
    loadProductWorkspace(state.selectedProductId),
    loadStageReview(state.selectedProductId),
  ]);
  if (gen !== state.loadGen) return;
  applyStageReviewResult(stageReview);
  await refreshQueue({ silent: true });
  await loadPortalStatus(state.selectedProductId);
  if (gen !== state.loadGen) return;
  applyWorkspacePayload(payload, { preserveDrafts });
  applyPromoteNotesIfNeeded();
  applyVerifyNotesIfNeeded();
  await syncCopyContractAfterWorkspace();
  renderProductHeader();
  renderActiveTab();
  if (restoreComposition && state.tab === "composition") {
    requestAnimationFrame(() => {
      if (scroll != null && $("workspaceScroll")) {
        $("workspaceScroll").scrollTop = scroll;
      }
      if (compositionScroll != null && $("compositionTableScroll")) {
        state.compositionView.scrollTop = compositionScroll;
        $("compositionTableScroll").scrollTop = compositionScroll;
      }
      if (!focusLineId) return;
      const tableRow = focusCompositionRow(focusLineId, { scroll: true });
      if (!$("compositionLineModalBackdrop")) openCompositionLineModal(focusLineId, tableRow);
      else refreshCompositionLineModal(focusLineId);
      const correctBtn = document.getElementById(`btn-correct-${focusLineId}`);
      const resolveBtn = document.getElementById(`btn-resolve-${focusLineId}`);
      const reconcileBtn = document.getElementById(`btn-reconcile-${focusLineId}`);
      const card = document.querySelector(`.line-card[data-line-id="${focusLineId}"]`);
      const preferred =
        focusControl === "correct"
          ? correctBtn
          : focusControl === "resolve"
            ? resolveBtn
            : focusControl === "reconcile"
              ? reconcileBtn
              : resolveBtn || correctBtn;
      (preferred || card?.querySelector("select") || $("compositionLineModalDialog"))?.focus?.();
    });
  }
}

/**
 * Leave the open product: guard unsaved edits, flush autosaves, clear per-product state. Returns false when the
 * user chose to stay. Shared by Back, the programme rail and Home so the unsaved-edit guard is never bypassed.
 */
async function leaveProduct(returnFocus = "backToQueueBtn") {
  if (!(await confirmLeaveDirty(returnFocus))) return false;
  if (state.compositionModalLineId && !(await requestCloseCompositionLineModal())) return false;
  await flushDetailsAutosave();
  await flushClassificationAutosave();
  await flushAllLineAutosaves();
  await flushActionsAutosave();
  state.selectedProductId = null;
  state.stageReview = [];
  state.stageReviewLoaded = false;
  state.stageReviewFailed = false;
  state.approvalNotice = null;
  state.pendingApproval = null;
  qcPortalPanel.reset();
  state.workerCompositionPreview = null;
  state.workerProductDetailsPreview = null;
  state.workerProductDetailsResult = null;
  state.workerReconcileResult = null;
  state.workerRebaseResult = null;
  state.workerExactOneRecoveryResult = null;
  state.portalTextRow = null;
  state.portalTextDraft = null;
  state.portalTextSaveStatus = "";
  state.promoteNotes = "";
  state.promoteNotesOrigin = "unset";
  state.verifyNotes = "";
  state.verifyNotesOrigin = "unset";
  state.copyContract = null;
  state.copyContractError = "";
  state.copyPick = null;
  stabilityReportUi.reset();
  state.docMode = "probing";
  state.docState = null;
  state.docLoadedFor = null;
  state.docNotice = "";
  state.queueRow = null;
  state.review = null;
  state.classification = null;
  state.classificationDraft = null;
  state.classificationBaseline = null;
  state.classificationSaveStatus = "";
  state.classificationOptions = {
    PRODUCT_TYPE: [],
    PRODUCT_CATEGORY: [],
    PRODUCT_SUBTYPE: [],
  };
  state.lines = [];
  state.actions = [];
  state.issues = [];
  state.detailsDraft = null;
  state.lineDrafts = new Map();
  state.postEntryReconcile = {
    open: false,
    lineId: null,
    targetIngredientFormOptionId: null,
    reason: "",
    trigger: null,
  };
  state.preservedAfterStale = false;
  $("staleBanner").hidden = true;
  programme?.onProductClosed();
  return true;
}

async function backToQueue() {
  if (!(await leaveProduct("backToQueueBtn"))) return;
  if (programme?.hasOrigin()) {
    await programme.restoreOrigin();
    return;
  }
  showPortalWorklistSurface();
}

function showPortalWorklistSurface() {
  setAppMode("queue");
  programme?.onWorklistShown();
  renderLenses();
  syncSearchClear();
  const search = $("queueSearch");
  if (search) search.value = state.queueView.search;
  if ($("worklistHome") && !$("worklistHome").hidden) renderWorklist({ restoreScroll: true });
  else renderQueue({ restoreScroll: true });
  requestAnimationFrame(() => {
    if ($("worklistHome") && !$("worklistHome").hidden) {
      restoreWorklistScroll();
      const wanted = state.worklistFocusedId;
      const rows = worklistRowEls();
      const exists = rows.some((row) => String(row.dataset.productId) === String(wanted));
      if (exists) focusWorklistRow(wanted);
      else if (rows[0]) focusWorklistRow(rows[0].dataset.productId);
      else $("worklistSearch")?.focus();
      return;
    }
    restoreQueueScroll();
    const wanted = state.queueView.openedProductId || state.queueView.focusedProductId;
    const rows = visibleQueueRowEls();
    const exists = rows.some((row) => String(row.dataset.productId) === String(wanted));
    if (exists) focusQueueRow(wanted);
    else if (rows[0]) focusQueueRow(rows[0].dataset.productId);
    else $("queueSearch")?.focus();
  });
}

async function handleStale(err) {
  state.preservedAfterStale = true;
  if (state.postEntryReconcile.open) closePostEntryReconcile();
  showToast(err.message, "warning", 6400);
  try {
    await reloadSelected({ preserveDrafts: true });
  } catch (reloadErr) {
    toastError(reloadErr);
  }
}

async function runMutation(fn) {
  if (!canWrite()) {
    showToast("This action is not available with read-only access.", "error");
    return;
  }
  if (state.busy) return;
  state.busy = true;
  applyPermissionUi();
  try {
    await fn();
    state.preservedAfterStale = false;
    $("staleBanner").hidden = true;
  } catch (err) {
    console.error("[eaushadhi] mutation failed", err);
    if (state.pendingApproval) {
      rememberApprovalRefusal(err);
      state.pendingApproval = null;
      await refreshStageReview({ render: true });
    }
    if (err instanceof EaushadhiRpcError && err.kind === ERROR_KIND.STALE) {
      await handleStale(err);
    } else {
      toastError(err);
    }
  } finally {
    state.pendingApproval = null;
    state.busy = false;
    applyPermissionUi();
    // whatever was drawn while the action ran was drawn as busy: draw it again
    if (state.selectedProductId && typeof renderActiveTab === "function" && isProductMode()) renderActiveTab();
  }
}

async function submitDetails(verify) {
  syncDetailsDraftFromForm();
  if (verify) {
    const reason = productDetailsVerifyPendingCopy(state.detailsDraft, {
      saveStatus: state.detailsSaveStatus,
    });
    if (
      !canVerifyProductDetails(state.detailsDraft, {
        canEdit: canWrite(),
        saveStatus: state.detailsSaveStatus,
      })
    ) {
      showToast(reason || "Product Details are not ready to verify.", "error");
      return;
    }
  }
  if (!verify) {
    await persistDetails(false);
    return;
  }
  state.pendingApproval = { stage: "details", itemKey: "" };
  state.approvalNotice = null;
  await runMutation(async () => {
    await savePendingPortalFields();
    await persistDetails(true);
    showToast("Product details approved.", "success");
    await reloadSelected();
  });
}

function linePayload(draft, verify) {
  return {
    sourceCompositionLineId: draft.sourceCompositionLineId,
    expectedRowVersion: draft.rowVersion,
    ingredientTypeOptionId: draft.ingredientTypeOptionId,
    ingredientFormOptionId: draft.ingredientFormOptionId,
    partUsedOptionId: draft.partUsedOptionId,
    measurementOptionId: draft.measurementOptionId,
    verify,
    reviewNotes: safeText(draft.reviewNotes) || null,
  };
}

/** Correction and reopen entries are written into the notes by the server; show them as history, not as typed notes. */
const LINE_HISTORY_ENTRY = /^(Working source corrected|Source reference set|\[REOPENED\]|Replacement inside a controlled revision)/i;

function splitLineNotes(value) {
  const lines = normalizeReviewNotesForDisplay(value || "").split("\n");
  return {
    history: lines.filter((line) => LINE_HISTORY_ENTRY.test(line)),
    own: lines.filter((line) => !LINE_HISTORY_ENTRY.test(line)).join("\n"),
  };
}

function lineHistoryHtml(value) {
  const { history } = splitLineNotes(value);
  if (!history.length) return "";
  const items = history.map((line) => `<li>${escapeHtml(line.replace(/^\[REOPENED\]\s*/i, "Reopened: "))}</li>`).join("");
  return `<details class="ea-line-history"><summary>Change history (${history.length})</summary><ul>${items}</ul></details>`;
}

const LINE_NOTE_WORDING = "Internal check: ingredient, part used, quantity and unit compared with the licensed source.";

/** An empty note starts with the usual wording; it can be changed and is saved with the line. */
function applyLineNoteWording(id, draft, row) {
  if (!draft || isVerifiedStatus(row.review_status)) return;
  if (normalizeReviewStatus(row.review_status) === "IN_REVIEW" && stageRow("line", id)?.saved_by_me !== true) return;
  const baseline = state.lineBaselines.get(id);
  if (lineDirty(draft, baseline) || splitLineNotes(draft.reviewNotes).own.trim()) return;
  const text = [...splitLineNotes(draft.reviewNotes).history, LINE_NOTE_WORDING].join("\n");
  draft.reviewNotes = text;
  if (baseline) baseline.reviewNotes = text;
}

async function persistLine(lineId, verify, { refresh = true } = {}) {
  const id = String(lineId);
  if (lineHalted.has(id) && !verify) return null;
  const draft = state.lineDrafts.get(id);
  if (!draft) return null;
  const row = state.lines.find((item) => idsEqual(item.source_composition_line_id, id));
  if (!verify && row && isVerifiedStatus(row.review_status)) return null;
  state.lineSaveStatus.set(id, "saving");
  patchAutosaveEl(`line-save-${id}`, "saving");
  const result = await saveLineReview(linePayload(draft, verify));
  if (result?.row_version != null) draft.rowVersion = result.row_version;
  state.lineBaselines.set(id, { ...draft });
  if (row && result?.review_status) row.review_status = result.review_status;
  if (row) {
    // the list and later actions read the row, so it takes what was just saved
    Object.assign(row, {
      selected_ingredient_type_option_id: draft.ingredientTypeOptionId,
      selected_ingredient_form_option_id: draft.ingredientFormOptionId,
      selected_part_used_option_id: draft.partUsedOptionId,
      selected_measurement_option_id: draft.measurementOptionId,
      review_notes: draft.reviewNotes,
      row_version: draft.rowVersion,
    });
    const listed = document.querySelector(`#compositionTableBody tr[data-line-id="${id}"]`);
    if (listed) {
      listed.outerHTML = compositionTableRowHtml(row);
      applyCompositionRowRoving();
    }
  }
  state.compositionCardsStale = true;
  state.lineSaveStatus.set(id, "saved");
  patchAutosaveEl(`line-save-${id}`, "saved");
  if (!verify && !document.querySelector(".sasv-toast")) showToast("Saved for review.", "success", 1800);
  if (refresh) await refreshStageReview();
  const chipHost = document.querySelector(`.line-card[data-line-id="${id}"] .line-head`);
  if (chipHost && result?.review_status) {
    const chips = chipHost.querySelectorAll(".status-chip");
    if (chips[0]) {
      chips[0].className = `status-chip ${reviewStatusChipClass(result.review_status)}`;
      chips[0].textContent = compositionReviewLabel(result.review_status);
    }
  }
  if (result?.review_status && idsEqual(state.compositionModalLineId, id)) {
    const summaryChip = document.querySelector("#compositionLineModalSummary .composition-line-summary-review");
    if (summaryChip) {
      summaryChip.className = `status-chip composition-line-summary-review ${reviewStatusChipClass(result.review_status)}`;
      summaryChip.textContent = compositionReviewLabel(result.review_status);
    }
  }
  renderCompositionToolbarActions();
  return result;
}

async function autosaveLine(lineId) {
  const id = String(lineId);
  if (lineHalted.has(id) || !canWrite()) return;
  if (lineInflight.has(id)) {
    lineQueued.add(id);
    return;
  }
  lineInflight.add(id);
  try {
    await persistLine(id, false);
  } catch (err) {
    handleAutosaveError(err, "line", id);
  } finally {
    lineInflight.delete(id);
    if (lineQueued.has(id)) {
      lineQueued.delete(id);
      void autosaveLine(id);
    }
  }
}

function queueLineAutosave(lineId, immediate) {
  const id = String(lineId);
  if (immediate) {
    flushDebounced(autosaveTimers, `line:${id}`);
    void autosaveLine(id);
    return;
  }
  scheduleDebounced(autosaveTimers, `line:${id}`, AUTOSAVE_DEBOUNCE_MS, () => {
    void autosaveLine(id);
  });
}

async function flushAllLineAutosaves() {
  const keys = [...autosaveTimers.keys()].filter((key) => String(key).startsWith("line:"));
  for (const key of keys) {
    const id = String(key).slice(5);
    if (flushDebounced(autosaveTimers, key)) await autosaveLine(id);
  }
}

async function persistDetails(verify) {
  const draft = state.detailsDraft;
  if (!draft) return null;
  if (!verify && detailsHalted) return null;
  if (!verify && isVerifiedStatus(state.review?.review_status)) return null;
  state.detailsSaveStatus = "saving";
  patchAutosaveEl("detailsAutosave", "saving");
  const result = await saveProductReview({
    productId: state.selectedProductId,
    expectedRowVersion: draft.rowVersion,
    permissionPurposeTermId: draft.permissionPurposeTermId,
    compositionTitle: safeText(draft.compositionTitle) || null,
    diseasesConditionsText: safeText(draft.diseasesConditions) || null,
    containsBhang: draft.containsBhang,
    containsOpium: draft.containsOpium,
    containsOtherNarcotic: draft.containsOtherNarcotic,
    containsScheduleE1: draft.containsScheduleE1,
    containsSelfGeneratedAlcohol: draft.containsSelfGeneratedAlcohol,
    reviewNotes: safeText(draft.reviewNotes) || null,
    verify,
  });
  if (result?.row_version != null && state.detailsDraft) {
    state.detailsDraft.rowVersion = result.row_version;
  }
  state.detailsBaseline = { ...state.detailsDraft };
  if (result?.review_status && state.review) state.review.review_status = result.review_status;
  state.detailsSaveStatus = "saved";
  patchAutosaveEl("detailsAutosave", "saved");
  await refreshStageReview();
  return result;
}

async function autosaveDetails() {
  if (detailsHalted || !canWrite()) return;
  if (detailsInflight) {
    detailsQueued = true;
    return;
  }
  detailsInflight = true;
  try {
    await onReviewRow(() => persistDetails(false));
    await autosavePortalText();
    await syncActionsFromDiseases();
  } catch (err) {
    handleAutosaveError(err, "details");
  } finally {
    detailsInflight = false;
    if (detailsQueued) {
      detailsQueued = false;
      void autosaveDetails();
    }
  }
}

function queueDetailsAutosave(immediate) {
  if (immediate) {
    flushDebounced(autosaveTimers, "details");
    void autosaveDetails();
    return;
  }
  scheduleDebounced(autosaveTimers, "details", AUTOSAVE_DEBOUNCE_MS, () => {
    void autosaveDetails();
  });
}

async function flushDetailsAutosave() {
  if (flushDebounced(autosaveTimers, "details")) await autosaveDetails();
}

// Details and portal text are two saves of one database row, so they are made one after the other.
let reviewRowChain = Promise.resolve();
function onReviewRow(save) {
  const next = reviewRowChain.then(save);
  reviewRowChain = next.catch(() => {});
  return next;
}

/** Saves the portal text by itself once it differs from what is stored. Approval stays a separate, deliberate step. */
function autosavePortalText() {
  const productId = state.selectedProductId;
  return onReviewRow(async () => {
    if (productId !== state.selectedProductId || !canWrite()) return;
    // once portal entry has begun, a correction is saved only with its reason; another person then approves it
    const entry = normalizeEntryStatus(editingEntryStatus());
    syncPortalTextDraftFromForm();
    if (entry !== "NOT_STARTED" && !(entry === "IN_PROGRESS" && safeText(state.portalTextDraft?.reason))) return;
    const draft = state.portalTextDraft;
    const details = state.detailsDraft;
    if (!draft || !details || portalTextBlockingReason()) return;
    const diseases = safeText(state.detailsBaseline?.diseasesConditions);
    if (!diseases || diseases !== safeText(details.diseasesConditions)) return; // Diseases is saved first
    if (safeText(draft.editableText) === safeText(state.portalTextRow?.selected_portal_text)) return;
    try {
      // saving Diseases moves the shared row on, so read where it stands now
      const fresh = await fetchProductPortalText(productId);
      await persistPortalText(false, fresh?.row_version);
    } catch (err) {
      handleAutosaveError(err, "portalText");
    }
  });
}

function queuePortalTextAutosave(immediate) {
  if (immediate) {
    flushDebounced(autosaveTimers, "portalText");
    void autosavePortalText();
    return;
  }
  scheduleDebounced(autosaveTimers, "portalText", AUTOSAVE_DEBOUNCE_MS, () => {
    void autosavePortalText();
  });
}

async function persistPortalFields() {
  const draft = state.portalFieldsDraft;
  if (!draft || !portalFieldsEditable()) return null;
  if (portalFieldsHalted) return null;
  if (!portalFieldsSaveReady(draft)) return null;
  state.portalFieldsSaveStatus = "saving";
  patchAutosaveEl("portalFieldsAutosave", "saving");
  const result = await saveProductDossierPortalFields({
    productId: state.selectedProductId,
    expectedRowVersion: draft.rowVersion,
    remarks: safeText(draft.remarks),
    portalShelfmonthRoute: safeText(draft.portalShelfmonthRoute),
  });
  if (result?.row_version != null && state.portalFieldsDraft) {
    state.portalFieldsDraft.rowVersion = result.row_version;
  }
  if (state.dossierPortalFields && result) {
    state.dossierPortalFields = {
      ...state.dossierPortalFields,
      remarks: result.remarks,
      portal_shelfmonth_route: result.portal_shelfmonth_route,
      row_version: result.row_version,
    };
  }
  state.portalFieldsBaseline = { ...state.portalFieldsDraft };
  state.portalFieldsSaveStatus = "saved";
  patchAutosaveEl("portalFieldsAutosave", "saved");
  return result;
}

async function autosavePortalFields() {
  if (portalFieldsHalted || !portalFieldsEditable()) return;
  if (portalFieldsInflight) {
    portalFieldsQueued = true;
    return;
  }
  portalFieldsInflight = true;
  try {
    await persistPortalFields();
  } catch (err) {
    handleAutosaveError(err, "portalFields");
  } finally {
    portalFieldsInflight = false;
    if (portalFieldsQueued) {
      portalFieldsQueued = false;
      void autosavePortalFields();
    }
  }
}

function queuePortalFieldsAutosave(immediate) {
  if (immediate) {
    flushDebounced(autosaveTimers, "portalFields");
    void autosavePortalFields();
    return;
  }
  scheduleDebounced(autosaveTimers, "portalFields", AUTOSAVE_DEBOUNCE_MS, () => {
    void autosavePortalFields();
  });
}

async function flushPortalFieldsAutosave() {
  if (flushDebounced(autosaveTimers, "portalFields")) await autosavePortalFields();
}

async function refreshPortalTextFromServer(result) {
  let row = null;
  if (result && typeof result === "object") {
    if (result.selected_portal_text !== undefined || result.canonical_text !== undefined) {
      row = result;
    } else if (result.selected_diseases_conditions_portal_text !== undefined) {
      // only the get call says who typed the wording
      row = await fetchProductPortalText(state.selectedProductId).catch(() => null);
    }
    if (!row && result.selected_diseases_conditions_portal_text !== undefined) {
      // portal_text_save returns the product_review row; normalize to get-RPC shape.
      row = {
        product_id: result.product_id,
        canonical_text: result.selected_diseases_conditions_text,
        suggested_portal_text: result.suggested_diseases_conditions_portal_text,
        selected_portal_text: result.selected_diseases_conditions_portal_text,
        generation_version: result.diseases_conditions_portal_generation_version,
        portal_review_status: result.diseases_conditions_portal_review_status,
        portal_review_notes: result.diseases_conditions_portal_review_notes,
        row_version: result.row_version,
        reviewed_by: result.diseases_conditions_portal_reviewed_by,
        reviewed_at: result.diseases_conditions_portal_reviewed_at,
      };
    }
  }
  if (!row) {
    row = await fetchProductPortalText(state.selectedProductId).catch(() => null);
  }
  if (!row) return;
  state.portalTextRow = { ...(state.portalTextRow || {}), ...row };
  state.portalTextDraft = newPortalTextDraft(state.portalTextRow);
}

async function persistPortalText(verify, rowVersion) {
  const draft = state.portalTextDraft;
  if (!draft) return null;
  state.portalTextSaveStatus = "saving";
  patchAutosaveEl("portalTextAutosave", "saving");
  const result = await saveProductPortalText({
    productId: state.selectedProductId,
    expectedRowVersion: rowVersion ?? draft.rowVersion,
    portalText: safeText(draft.editableText),
    verify,
    reason: safeText(draft.reason) || null,
  });
  await refreshPortalTextFromServer(result);
  // the next Details save must start from the row as it is now
  if (result?.row_version != null) {
    if (state.detailsDraft) state.detailsDraft.rowVersion = result.row_version;
    if (state.detailsBaseline) state.detailsBaseline.rowVersion = result.row_version;
  }
  state.portalTextSaveStatus = "saved";
  patchAutosaveEl("portalTextAutosave", "saved");
  if (!verify) {
    // saved on the way, without a re-render: the chip and quick buttons catch up here
    const chipEl = $("portalDiseasesCard")?.closest(".section-card")?.querySelector(".section-title-row .status-chip");
    if (chipEl) {
      chipEl.replaceChildren();
      chipEl.textContent = humanStatus("IN_REVIEW");
    }
    paintQuickButtons();
  }
  return result;
}

async function submitPortalText(verify) {
  syncPortalTextDraftFromForm();
  const blocked = verify ? portalTextApprovalReason() : portalTextBlockingReason();
  if (blocked) {
    showToast(blocked, "error");
    return;
  }
  await runMutation(async () => {
    try {
      flushDebounced(autosaveTimers, "portalText");
      await reviewRowChain;
      syncPortalTextDraftFromForm();
      const fresh = await fetchProductPortalText(state.selectedProductId);
      await persistPortalText(verify, fresh?.row_version);
    } catch (err) {
      const stale = err instanceof EaushadhiRpcError && err.kind === ERROR_KIND.STALE;
      state.portalTextSaveStatus = stale ? "stale" : "failed";
      patchAutosaveEl("portalTextAutosave", state.portalTextSaveStatus);
      if (stale) await refreshPortalTextFromServer(null);
      throw err;
    }
    showToast(
      verify ? "Portal text approved." : "Portal text saved for review.",
      "success",
    );
    renderDetails();
  });
}

async function persistClassification(verify) {
  const draft = state.classificationDraft;
  if (!draft) return null;
  if (!verify && classificationHalted) return null;
  if (!verify && isVerifiedStatus(state.classification?.review_status)) return null;
  const subtypeMode = resolveClassificationSubtypeMode(draft);
  state.classificationSaveStatus = "saving";
  patchAutosaveEl("classificationAutosave", "saving");
  const result = await saveProductClassificationReview({
    productId: state.selectedProductId,
    expectedRowVersion: draft.rowVersion,
    productTypeOptionId: draft.productTypeOptionId,
    productCategoryOptionId: draft.productCategoryOptionId,
    productSubtypeOptionId: subtypeMode === "OPTION" ? draft.productSubtypeOptionId : null,
    subtypeMode,
    reviewNotes: safeText(draft.reviewNotes) || null,
    verify,
  });
  if (result?.row_version != null && state.classificationDraft) {
    state.classificationDraft.rowVersion = result.row_version;
    state.classificationDraft.reviewStatus = result.review_status || state.classificationDraft.reviewStatus;
    state.classificationDraft.subtypeMode = result.selected_subtype_mode || subtypeMode;
  }
  if (state.classification && result) {
    state.classification = {
      ...state.classification,
      ...result,
      review_status: result.review_status,
      row_version: result.row_version,
      selected_subtype_mode: result.selected_subtype_mode,
    };
  }
  state.classificationBaseline = { ...state.classificationDraft };
  state.classificationSaveStatus = "saved";
  patchAutosaveEl("classificationAutosave", "saved");
  await refreshStageReview();
  return result;
}

async function autosaveClassification() {
  if (classificationHalted || !canWrite()) return;
  if (classificationInflight) {
    classificationQueued = true;
    return;
  }
  classificationInflight = true;
  try {
    await persistClassification(false);
  } catch (err) {
    handleAutosaveError(err, "classification");
  } finally {
    classificationInflight = false;
    if (classificationQueued) {
      classificationQueued = false;
      void autosaveClassification();
    }
  }
}

function queueClassificationAutosave(immediate) {
  if (immediate) {
    flushDebounced(autosaveTimers, "classification");
    void autosaveClassification();
    return;
  }
  scheduleDebounced(autosaveTimers, "classification", AUTOSAVE_DEBOUNCE_MS, () => {
    void autosaveClassification();
  });
}

async function flushClassificationAutosave() {
  if (flushDebounced(autosaveTimers, "classification")) await autosaveClassification();
}

async function reloadClassificationScopedOptions(typeId) {
  if (!typeId) {
    state.classificationOptions = {
      ...state.classificationOptions,
      PRODUCT_CATEGORY: [],
      PRODUCT_SUBTYPE: [],
    };
    return;
  }
  const [categories, subtypes] = await Promise.all([
    fetchProductClassificationOptions("PRODUCT_CATEGORY", typeId),
    fetchProductClassificationOptions("PRODUCT_SUBTYPE", typeId),
  ]);
  state.classificationOptions = {
    ...state.classificationOptions,
    PRODUCT_CATEGORY: categories,
    PRODUCT_SUBTYPE: subtypes,
  };
}

async function handleClassificationTypeChange() {
  if (!state.classificationDraft) return;
  if (!canEditReviewedSection(state.classification?.review_status)) return;
  const typeId = optionId($("fldClassProductType")?.value);
  state.classificationDraft.productTypeOptionId = typeId;
  await reloadClassificationScopedOptions(typeId);
  const cleared = clearIncompatibleClassificationChildren({
    productTypeOptionId: typeId,
    productCategoryOptionId: state.classificationDraft.productCategoryOptionId,
    productSubtypeOptionId: state.classificationDraft.productSubtypeOptionId,
    categoryOptions: state.classificationOptions.PRODUCT_CATEGORY,
    subtypeOptions: state.classificationOptions.PRODUCT_SUBTYPE,
  });
  state.classificationDraft = {
    ...state.classificationDraft,
    ...cleared,
  };
  renderDetails();
  queueClassificationAutosave(true);
}

async function submitClassification(verify) {
  syncClassificationDraftFromForm();
  if (verify) {
    const reason = classificationVerifyPendingCopy(state.classificationDraft, {
      saveStatus: state.classificationSaveStatus,
      reviewStatus: state.classification?.review_status,
      categoryOptions: state.classificationOptions.PRODUCT_CATEGORY,
      subtypeOptions: state.classificationOptions.PRODUCT_SUBTYPE,
    });
    if (
      !canVerifyClassification(state.classificationDraft, {
        canEdit: canWrite(),
        saveStatus: state.classificationSaveStatus,
        reviewStatus: state.classification?.review_status,
        categoryOptions: state.classificationOptions.PRODUCT_CATEGORY,
        subtypeOptions: state.classificationOptions.PRODUCT_SUBTYPE,
      })
    ) {
      showToast(reason || "Portal Classification is not ready to verify.", "error");
      return;
    }
  }
  flushDebounced(autosaveTimers, "classification");
  if (!verify) {
    await autosaveClassification();
    return;
  }
  state.pendingApproval = { stage: "classification", itemKey: "" };
  state.approvalNotice = null;
  await runMutation(async () => {
    await savePendingPortalFields();
    await persistClassification(true);
    showToast("Portal Classification approved.", "success");
    await reloadSelected({ preserveDrafts: false });
  });
}

async function persistActions(verify) {
  if (!verify && actionsHalted) return null;
  if (!verify && isVerifiedStatus(state.actionsReviewStatus)) return null;
  const actions = state.actionsDraft.map((item) => safeText(item)).filter(Boolean);
  state.actionsSaveStatus = "saving";
  patchAutosaveEl("actionsAutosave", "saving");
  const result = await saveProductActions({
    productId: state.selectedProductId,
    expectedWorkflowRowVersion: state.queueRow?.workflow_row_version,
    actions,
    verify,
  });
  if (result?.workflow_row_version != null && state.queueRow) {
    state.queueRow.workflow_row_version = result.workflow_row_version;
  }
  if (result?.review_status) state.actionsReviewStatus = result.review_status;
  state.actionsBaseline = [...state.actionsDraft];
  state.actionsSaveStatus = "saved";
  patchAutosaveEl("actionsAutosave", "saved");
  await refreshStageReview();
  return result;
}

async function autosaveActions() {
  if (actionsHalted || !canWrite()) return;
  if (actionsInflight) {
    actionsQueued = true;
    return;
  }
  actionsInflight = true;
  try {
    await persistActions(false);
  } catch (err) {
    handleAutosaveError(err, "actions");
  } finally {
    actionsInflight = false;
    if (actionsQueued) {
      actionsQueued = false;
      void autosaveActions();
    }
  }
}

function queueActionsAutosave(immediate) {
  if (immediate) {
    flushDebounced(autosaveTimers, "actions");
    void autosaveActions();
    return;
  }
  scheduleDebounced(autosaveTimers, "actions", AUTOSAVE_DEBOUNCE_MS, () => {
    void autosaveActions();
  });
}

async function flushActionsAutosave() {
  if (flushDebounced(autosaveTimers, "actions")) await autosaveActions();
}

function handleAutosaveError(err, scope, lineId) {
  console.error("[eaushadhi] autosave failed", err);
  const kind = err instanceof EaushadhiRpcError ? err.kind : classifyRpcError(err).kind;
  const publicMessage = userMessageForError(err);
  const message = /^save failed/i.test(publicMessage)
    ? publicMessage
    : `Save failed. ${publicMessage}`;
  if (kind === ERROR_KIND.STALE) {
    if (scope === "line") {
      lineHalted.add(String(lineId));
      state.lineSaveStatus.set(String(lineId), "stale");
      patchAutosaveEl(`line-save-${lineId}`, "stale");
    } else if (scope === "details") {
      detailsHalted = true;
      state.detailsSaveStatus = "stale";
      patchAutosaveEl("detailsAutosave", "stale");
    } else if (scope === "portalFields") {
      portalFieldsHalted = true;
      state.portalFieldsSaveStatus = "stale";
      patchAutosaveEl("portalFieldsAutosave", "stale");
    } else if (scope === "classification") {
      classificationHalted = true;
      state.classificationSaveStatus = "stale";
      patchAutosaveEl("classificationAutosave", "stale");
      showToast("Server data changed - refresh/review required", "error", 6400);
      void reloadSelected({ preserveDrafts: false });
      return;
    } else {
      actionsHalted = true;
      state.actionsSaveStatus = "stale";
      patchAutosaveEl("actionsAutosave", "stale");
    }
    showToast("Server data changed - refresh/review required", "error", 6400);
    return;
  }
  if (scope === "line") {
    state.lineSaveStatus.set(String(lineId), "failed");
    patchAutosaveEl(`line-save-${lineId}`, "failed");
  } else if (scope === "details") {
    state.detailsSaveStatus = "failed";
    patchAutosaveEl("detailsAutosave", "failed");
  } else if (scope === "portalFields") {
    state.portalFieldsSaveStatus = "failed";
    patchAutosaveEl("portalFieldsAutosave", "failed");
  } else if (scope === "classification") {
    state.classificationSaveStatus = "failed";
    patchAutosaveEl("classificationAutosave", "failed");
  } else {
    state.actionsSaveStatus = "failed";
    patchAutosaveEl("actionsAutosave", "failed");
  }
  showToast(message, "error", 5200);
}

async function waitLineIdle(lineId) {
  const id = String(lineId);
  while (lineInflight.has(id)) {
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
}

async function submitLine(lineId, verify) {
  const id = String(lineId);
  const draft = state.lineDrafts.get(id);
  if (!draft) return;
  const row = state.lines.find((item) => idsEqual(item.source_composition_line_id, lineId));
  if (verify) {
    const saveStatus = state.lineSaveStatus.get(id) || "";
    const reason = lineVerifyPendingCopy({
      row,
      draft,
      issues: state.issues,
      lineId,
      reviewStatus: row?.review_status,
      saveStatus,
    });
    if (
      !canVerifyCompositionLine({
        row,
        draft,
        issues: state.issues,
        lineId,
        reviewStatus: row?.review_status,
        saveStatus,
        canEdit: canWrite(),
      })
    ) {
      showToast(reason || "This line is not ready to verify.", "error");
      return;
    }
  } else {
    const saveUi = lineSaveForReviewUi({
      reviewStatus: row?.review_status,
      draft,
      baseline: state.lineBaselines.get(id),
      stageRow: stageRow("line", id),
      canWrite: canWrite(),
      busy: state.busy,
    });
    if (!saveUi.visible || !saveUi.enabled) {
      showToast(saveUi.title || "This line cannot be saved for review right now.", "error");
      syncLineSaveReviewUi(id);
      return;
    }
  }
  flushDebounced(autosaveTimers, `line:${lineId}`);
  await waitLineIdle(lineId);
  if (!verify) {
    if (lineHalted.has(id) || !canWrite()) {
      showToast(
        "This line has a save conflict. Refresh the product, then save for review again.",
        "error",
      );
      syncLineSaveReviewUi(id);
      syncLineVerifyUi(id);
      return;
    }
    await autosaveLine(lineId);
    syncLineSaveReviewUi(id);
    syncLineVerifyUi(id);
    return;
  }
  state.pendingApproval = { stage: "line", itemKey: String(lineId) };
  state.approvalNotice = null;
  await runMutation(async () => {
    await persistLine(lineId, true);
    showToast("Line approved.", "success");
    await reloadSelected({ preserveDrafts: true, restoreComposition: true, focusLineId: lineId });
    refreshCompositionLineModal(lineId, { focusNext: true });
  });
}

async function submitActions(verify) {
  if (verify) {
    const reason = actionSetVerifyPendingCopy({
      actions: state.actionsDraft,
      reviewStatus: state.actionsReviewStatus,
      saveStatus: state.actionsSaveStatus,
    });
    if (
      !canVerifyActionSet({
        actions: state.actionsDraft,
        reviewStatus: state.actionsReviewStatus,
        saveStatus: state.actionsSaveStatus,
        canEdit: canWrite(),
      })
    ) {
      showToast(reason || "Pharmacological actions are not ready to verify.", "error");
      return;
    }
  }
  if (!verify) {
    await persistActions(false);
    return;
  }
  state.pendingApproval = { stage: "actions", itemKey: "" };
  state.approvalNotice = null;
  await runMutation(async () => {
    await savePendingPortalFields();
    await persistActions(true);
    showToast("Pharmacological actions approved.", "success");
    await reloadSelected();
  });
}

async function saveActionsForReview() {
  state.approvalNotice = null;
  await runMutation(async () => {
    await persistActions(false);
    showToast("Saved for review. A different approver can now approve it.", "success");
    await reloadSelected();
  });
}

function reopenCopy(kind) {
  if (kind === "line") {
    return {
      title: "Reopen for correction",
      body: "This ingredient has already been approved. Reopening it will return the line to In Review.",
      confirm: "Reopen line",
      reason: "Reopened to correct an approved ingredient line.",
    };
  }
  if (kind === "details") {
    return {
      title: "Reopen Product Details",
      body: "Product Details have already been approved. Reopening will return the section to In Review.",
      confirm: "Reopen Product Details",
      reason: "Reopened to correct the approved Product Details.",
    };
  }
  if (kind === "classification") {
    return {
      title: "Reopen Portal Classification",
      body: "Portal Classification has already been approved. Reopening will return the section to In Review.",
      confirm: "Reopen Portal Classification",
      reason: "Reopened to correct the approved Portal Classification.",
    };
  }
  return {
    title: "Reopen Actions",
    body: "Pharmacological actions have already been approved. Reopening will return the section to In Review.",
    confirm: "Reopen Actions",
    reason: "Reopened to correct the approved pharmacological actions.",
  };
}

function ingredientFormOptionDisplay(option, fallbackId = null) {
  if (!option) return fallbackId ? `Option ${fallbackId}` : "Not selected";
  const label = displayText(option.label, `Option ${fallbackId || ""}`);
  const externalId = safeText(option.external_id);
  return externalId ? `${label} / ${externalId}` : label;
}

function syncPostEntryReconcileConfirm(authority = null) {
  const current = authority || currentPostEntryIngredientFormReconcile(
    state.postEntryReconcile.lineId,
  );
  const targetId = state.postEntryReconcile.targetIngredientFormOptionId;
  const targetEligible = current.options.some((option) =>
    idsEqual(option.portal_option_id ?? option.id, targetId),
  );
  const ok = targetEligible && canSubmitPostEntryIngredientFormReconcile({
    availability: current.availability,
    currentIngredientFormOptionId: current.draft?.ingredientFormOptionId,
    targetIngredientFormOptionId: targetId,
    reason: state.postEntryReconcile.reason,
  });
  const button = $("postEntryReconcileConfirm");
  if (button) {
    button.disabled = !ok || state.busy;
    button.dataset.forceDisabled = ok ? "false" : "true";
  }
  return ok;
}

function renderPostEntryReconcileBody() {
  const host = $("postEntryReconcileBody");
  if (!host) return;
  const authority = currentPostEntryIngredientFormReconcile(
    state.postEntryReconcile.lineId,
  );
  const currentId = authority.draft?.ingredientFormOptionId;
  const currentOption = (state.catalogs.portalOptions.INGREDIENT_FORM || []).find(
    (option) => idsEqual(option.portal_option_id ?? option.id, currentId),
  );
  host.innerHTML = `
    <div class="form-field">
      <span class="muted-note">Ingredient name</span>
      <strong>${escapeHtml(sourceFieldDisplay(authority.line?.raw_ingredient_name))}</strong>
    </div>
    <div class="form-field">
      <span class="muted-note">Current Ingredient Form</span>
      <strong>${escapeHtml(ingredientFormOptionDisplay(currentOption, currentId))}</strong>
    </div>
    <div class="form-field">
      <label for="fldPostEntryIngredientForm">Proposed Ingredient Form</label>
      <select id="fldPostEntryIngredientForm" class="sasv-control" data-edit-action="true" required>
        ${optionHtml(authority.options, state.postEntryReconcile.targetIngredientFormOptionId)}
      </select>
    </div>
    <div class="form-field">
      <label for="fldPostEntryReconcileReason">Reason</label>
      <textarea id="fldPostEntryReconcileReason" class="sasv-control" rows="3" data-edit-action="true" required>${escapeHtml(state.postEntryReconcile.reason)}</textarea>
    </div>
    <p class="muted-note">Post-entry reconciliation updates the governed Composition mapping only. It does not modify the e-Aushadhi portal.</p>`;
  syncPostEntryReconcileConfirm(authority);
  applyPermissionUi();
}

function closePostEntryReconcile() {
  const trigger = state.postEntryReconcile.trigger;
  state.postEntryReconcile = {
    open: false,
    lineId: null,
    targetIngredientFormOptionId: null,
    reason: "",
    trigger: null,
  };
  const backdrop = $("postEntryReconcileBackdrop");
  if (backdrop) backdrop.hidden = true;
  trigger?.focus?.();
}

function openPostEntryReconcile(lineId, trigger) {
  const authority = currentPostEntryIngredientFormReconcile(lineId);
  if (!authority.availability.enabled || !authority.line || !authority.draft) {
    showToast(authority.availability.reason || "This reconciliation action is unavailable.", "info");
    return false;
  }
  if (!authority.options.length) {
    showToast("No governed Ingredient Form options are currently available.", "info");
    return false;
  }
  state.postEntryReconcile = {
    open: true,
    lineId: String(lineId),
    targetIngredientFormOptionId: null,
    reason: "",
    trigger: trigger || null,
  };
  $("postEntryReconcileBackdrop").hidden = false;
  renderPostEntryReconcileBody();
  $("postEntryReconcileDialog")?.focus();
  requestAnimationFrame(() => $("fldPostEntryIngredientForm")?.focus());
  return true;
}

async function submitPostEntryReconcile() {
  const lineId = state.postEntryReconcile.lineId;
  const authority = currentPostEntryIngredientFormReconcile(lineId);
  const targetId = state.postEntryReconcile.targetIngredientFormOptionId;
  const reason = safeText(state.postEntryReconcile.reason);
  const targetEligible = authority.options.some((option) =>
    idsEqual(option.portal_option_id ?? option.id, targetId),
  );
  const canSubmit = targetEligible && canSubmitPostEntryIngredientFormReconcile({
    availability: authority.availability,
    currentIngredientFormOptionId: authority.draft?.ingredientFormOptionId,
    targetIngredientFormOptionId: targetId,
    reason,
  });
  if (!canSubmit) {
    showToast(
      authority.availability.reason || "Choose a different governed Ingredient Form and provide a reason.",
      "info",
    );
    return;
  }
  await runMutation(async () => {
    try {
      await reconcilePostEntryLineIngredientForm({
        sourceCompositionLineId: authority.line.source_composition_line_id,
        expectedLineRowVersion: authority.draft.rowVersion,
        expectedWorkflowRowVersion: state.queueRow.workflow_row_version,
        ingredientFormOptionId: targetId,
        reason,
      });
    } catch (err) {
      if (!(err instanceof EaushadhiRpcError && err.kind === ERROR_KIND.STALE)) {
        closePostEntryReconcile();
        await reloadSelected({ restoreComposition: true, focusLineId: lineId });
      }
      throw err;
    }
    closePostEntryReconcile();
    showToast("Ingredient Form mapping reconciled.", "success");
    await reloadSelected({
      restoreComposition: true,
      focusLineId: lineId,
      focusControl: "reconcile",
    });
  });
}

/** Icon and words on wide screens, the icon alone on narrow ones (the words stay for screen readers). */
function setReopenButtons(confirmLabel) {
  const icon = (d) => `<svg class="ea-doc-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="${d}"/></svg>`;
  $("reopenCancel").innerHTML = `${icon("M18 6 6 18M6 6l12 12")}<span class="ea-doc-btn-label">Cancel</span>`;
  $("reopenConfirm").innerHTML = `${icon("M20 6 9 17l-5-5")}<span class="ea-doc-btn-label">${escapeHtml(confirmLabel)}</span>`;
}

function renderReopenBody() {
  const host = $("reopenBody");
  if (!host) return;
  const portal = PORTAL_ACTIONS[state.reopen.kind];
  if (portal) {
    $("reopenTitle").textContent = portal.title;
    setReopenButtons(portal.label);
    host.innerHTML = portalDialogHtml(state.reopen.kind, state.reopen, new Date().toLocaleDateString("en-CA"), { onPortal: currentPortalStage() !== "open" });
    syncReopenConfirm();
    applyPermissionUi();
    return;
  }
  const copy = reopenCopy(state.reopen.kind);
  $("reopenTitle").textContent = copy.title;
  setReopenButtons(copy.confirm);
  host.innerHTML = `
    <p class="muted-note">${escapeHtml(copy.body)}</p>
    <div class="form-field">
      <label for="fldReopenReason">Reason for reopening</label>
      <textarea id="fldReopenReason" class="sasv-control" rows="3" data-edit-action="true" required>${escapeHtml(state.reopen.reason || "")}</textarea>
    </div>
    <div class="form-field">
      <label for="fldReopenWord">Type ${REOPEN_CONFIRM_WORD} to confirm</label>
      <input id="fldReopenWord" class="sasv-control" type="text" autocomplete="off" spellcheck="false" data-edit-action="true" value="${escapeHtml(state.reopen.word || "")}">
    </div>
    <p class="muted-note">The person who approved it cannot reopen it.${currentPortalStage() === "verified" ? " This product is on the portal, so reopening marks it Portal needs update." : ""}</p>`;
  const btn = $("reopenConfirm");
  const ok = reopenReady();
  if (btn) {
    btn.disabled = !ok || !canWrite();
    btn.dataset.forceDisabled = ok ? "false" : "true";
  }
  applyPermissionUi();
}

function syncReopenConfirm() {
  const btn = $("reopenConfirm");
  if (!btn) return;
  const ok = reopenReady();
  btn.disabled = !ok || !canWrite() || state.busy;
  btn.dataset.forceDisabled = ok ? "false" : "true";
}

function openPortalAction(kind, trigger) {
  if (!PORTAL_ACTIONS[kind] || !canWrite()) return;
  state.reopen = { open: true, kind, lineId: null, reason: (currentPortalStage() === "open" && PORTAL_ACTIONS[kind].prefillOpen) || PORTAL_ACTIONS[kind].prefill || "", word: "", date: new Date().toLocaleDateString("en-CA"), trigger };
  $("reopenBackdrop").hidden = false;
  renderReopenBody();
  $("reopenDialog")?.focus();
}

async function submitPortalAction() {
  const kind = state.reopen.kind;
  if (!portalActionReady(kind, state.reopen)) return;
  const args = portalActionArgs(kind, { productId: state.selectedProductId, rowVersion: state.portalStatus?.row_version, draft: state.reopen });
  await runMutation(async () => {
    await recordPortalAction(PORTAL_ACTIONS[kind].rpc, args);
    closeReopen();
    showToast(PORTAL_ACTIONS[kind].done, "success");
    programme?.onLegacyWrite({ productId: state.selectedProductId });
    // reopening and finishing change the study and file approvals too, so read those again
    state.docLoadedFor = null;
    if (qcRegisterUi.state.productId === Number(state.selectedProductId)) void qcRegisterUi.reload();
    await reloadSelected();
  });
}

function reopenReady() {
  if (PORTAL_ACTIONS[state.reopen.kind]) return portalActionReady(state.reopen.kind, state.reopen);
  return safeText(state.reopen.reason).length >= 10 && state.reopen.word === REOPEN_CONFIRM_WORD;
}

function closeReopen() {
  const trigger = state.reopen.trigger;
  state.reopen = { open: false, kind: null, lineId: null, reason: "", word: "", trigger: null };
  const backdrop = $("reopenBackdrop");
  if (backdrop) backdrop.hidden = true;
  if (trigger && typeof trigger.focus === "function") trigger.focus();
}

function openReopen(kind, trigger, lineId = null) {
  const availability = currentPreEntryReopenAvailability(kind, lineId);
  if (!availability.enabled) {
    if (availability.reason) showToast(availability.reason, "info");
    return false;
  }
  state.reopen = {
    open: true,
    kind,
    lineId,
    reason: reopenCopy(kind).reason,
    word: "",
    trigger: trigger || null,
  };
  const backdrop = $("reopenBackdrop");
  if (backdrop) backdrop.hidden = false;
  renderReopenBody();
  $("reopenDialog")?.focus();
  requestAnimationFrame(() => $("fldReopenWord")?.focus());
  return true;
}

async function submitReopen() {
  if (PORTAL_ACTIONS[state.reopen.kind]) return submitPortalAction();
  const reason = safeText(state.reopen.reason);
  if (!reopenReady()) return;
  const confirmWord = state.reopen.word;
  const kind = state.reopen.kind;
  const lineId = state.reopen.lineId;
  const availability = currentPreEntryReopenAvailability(kind, lineId);
  if (!availability.enabled) {
    closeReopen();
    showToast(availability.reason || "This pre-entry correction action is unavailable.", "info");
    return;
  }
  await runMutation(async () => {
    if (kind === "line") {
      const draft = state.lineDrafts.get(String(lineId));
      await reopenLineReview({
        sourceCompositionLineId: lineId,
        expectedRowVersion: draft?.rowVersion,
        reason,
        confirmWord,
      });
    } else if (kind === "details") {
      await reopenProductReview({
        productId: state.selectedProductId,
        expectedRowVersion: state.detailsDraft?.rowVersion,
        reason,
        confirmWord,
      });
    } else if (kind === "classification") {
      await reopenProductClassification({
        productId: state.selectedProductId,
        expectedRowVersion: state.classificationDraft?.rowVersion,
        reason,
        confirmWord,
      });
    } else {
      await reopenProductActions({
        productId: state.selectedProductId,
        expectedWorkflowRowVersion: state.queueRow?.workflow_row_version,
        reason,
        confirmWord,
      });
    }
    closeReopen();
    showToast("Section reopened for correction.", "success");
    await reloadSelected({
      restoreComposition: kind === "line",
      focusLineId: kind === "line" ? lineId : null,
      focusControl: kind === "line" ? "correct" : null,
    });
  });
}

function renderVerifyReviewedBody() {
  const host = $("verifyReviewedBody");
  if (!host) return;
  const summary = reviewedLinesSummary();
  const eligible = summary.eligible.length;
  const nameOf = (row) => `<span class="ea-approve-no">${escapeHtml(displayText(row.source_row_no))}</span><span class="ea-approve-name">${escapeHtml(sourceFieldDisplay(row.raw_ingredient_name))}</span>`;
  const ready = state.lines.filter((row) => summary.eligible.includes(optionId(row.source_composition_line_id)));
  const waiting = [
    ["Not yet saved for review", summary.pending],
    ["Details missing", summary.incomplete],
    ["Open issue", summary.blocking],
    ["Already approved", summary.verified],
  ].filter(([, count]) => count > 0);
  // Say what each unfinished reviewed line lacks, so it can be completed
  const lacking = state.lines
    .filter((row) => normalizeReviewStatus(row.review_status) === "IN_REVIEW" && !summary.eligible.includes(optionId(row.source_composition_line_id)))
    .map((row) => {
      const id = optionId(row.source_composition_line_id);
      const why = lineVerifyPendingCopy({ row, draft: state.lineDrafts.get(id) || lineDraftFromRow(row), issues: state.issues, lineId: id, reviewStatus: row.review_status });
      return why ? `<li>${nameOf(row)}<span class="ea-approve-why">${escapeHtml(why)}</span></li>` : "";
    })
    .join("");
  host.innerHTML = `
    <p class="ea-approve-lead"><strong>${eligible}</strong> ${eligible === 1 ? "line is" : "lines are"} ready to approve</p>
    ${ready.length ? `<ul class="ea-approve-list">${ready.map((row) => `<li>${nameOf(row)}</li>`).join("")}</ul>` : ""}
    ${lacking ? `<h3 class="ea-approve-head">Needs completing</h3><ul class="ea-approve-list ea-approve-list--lacking">${lacking}</ul>` : ""}
    ${waiting.length ? `<h3 class="ea-approve-head">Not included</h3><dl class="ea-approve-counts">${waiting.map(([term, count]) => `<div><dt>${term}</dt><dd>${count}</dd></div>`).join("")}</dl>` : ""}`;
  const btn = $("verifyReviewedConfirm");
  if (btn) {
    btn.innerHTML = `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false"><path d="M3 8.5l3.2 3L13 4.8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"></path></svg><span>${escapeHtml(verifyReviewedConfirmLabel(eligible))}</span>`;
    const batchRunning = state.verifyReviewed.running === true;
    const ok = eligible > 0 && canWrite() && !batchRunning;
    btn.disabled = !ok || state.busy;
    btn.setAttribute("aria-disabled", btn.disabled ? "true" : "false");
    btn.dataset.forceDisabled = ok ? "false" : "true";
  }
  applyPermissionUi();
}

function closeVerifyReviewed() {
  state.verifyReviewed.open = false;
  const backdrop = $("verifyReviewedBackdrop");
  if (backdrop) backdrop.hidden = true;
  $("btnVerifyReviewedLines")?.focus();
}

function openVerifyReviewed() {
  if (state.verifyReviewed.running) return;
  state.verifyReviewed.open = true;
  const backdrop = $("verifyReviewedBackdrop");
  if (backdrop) backdrop.hidden = false;
  renderVerifyReviewedBody();
  $("verifyReviewedDialog")?.focus();
}

async function submitVerifyReviewed() {
  if (state.verifyReviewed.running) return;
  const summary = reviewedLinesSummary();
  const ids = summary.eligible.slice();
  if (!ids.length) {
    showToast(verifyReviewedEmptyGuidance(0), "error");
    return;
  }
  state.verifyReviewed.running = true;
  closeVerifyReviewed();
  renderCompositionToolbarActions();
  try {
    let approved = 0;
    const failures = [];
    for (const id of ids) {
      try {
        flushDebounced(autosaveTimers, `line:${id}`);
        await waitLineIdle(id);
        const draft = state.lineDrafts.get(String(id));
        if (!draft || !lineSelectionsComplete(draft) || lineSourceGaps(state.lines.find((item) => idsEqual(item.source_composition_line_id, id))).length) {
          failures.push("OTHER");
          continue;
        }
        await persistLine(id, true, { refresh: false });
        approved += 1;
      } catch (err) {
        console.error("[eaushadhi] approve reviewed line failed", err);
        failures.push(fourEyesMessage(err)?.code || "OTHER");
      }
    }
    const grouped = bulkApprovalSummary(failures);
    const toast = grouped
      ? (approved ? `Approved ${approved}. ${grouped}.` : `${grouped}.`)
      : `Approved ${approved} reviewed lines.`;
    showToast(toast, failures.length ? "warning" : "success", 5200);
    await refreshStageReview();
    await reloadSelected({ restoreComposition: true });
  } finally {
    state.verifyReviewed.running = false;
    renderCompositionToolbarActions();
  }
}

async function hashFileSha256(file) {
  if (!file || !globalThis.crypto?.subtle) return null;
  const buf = await file.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function currentPromoteEligibility() {
  const row = state.queueRow || {};
  const review = state.review || {};
  const evidence = state.evidence || {};
  return canPromoteFormulation({
    canEdit: canWrite(),
    productReviewStatus: review.review_status,
    compositionReviewComplete: row.composition_review_complete,
    verifiedLines: row.verified_lines ?? evidence.composition_lines_verified,
    compositionLines: row.composition_lines ?? evidence.composition_lines_total,
    openBlockers: row.open_blockers,
    errorOrBlockerIssueCount: openErrorOrBlockerCount(state.issues),
    approvedFormulationPresent: evidence.approved_formulation_present,
    workflowRowVersion: row.workflow_row_version,
  });
}

function currentVerifyArgs() {
  const row = state.queueRow || {};
  const review = state.review || {};
  const evidence = state.evidence || {};
  return {
    canEdit: canWrite(),
    compositionReviewComplete: row.composition_review_complete,
    verifiedLines: row.verified_lines ?? evidence.composition_lines_verified,
    compositionLines: row.composition_lines ?? evidence.composition_lines_total,
    openBlockers: row.open_blockers,
    workflowRowVersion: row.workflow_row_version,
    dossierReady: row.dossier_ready === true || evidence.dossier_ready === true,
    entryStatus: row.entry_status,
    reviewStatus: review.review_status ?? row.review_status,
  };
}

function currentVerifyEligibility() {
  return canVerifyProductWorkflow(currentVerifyArgs());
}

function applyPromoteNotesIfNeeded() {
  if (
    shouldApplyPromoteNotesDefault({
      formulationPromoted: state.evidence?.approved_formulation_present === true,
      promotionEligible: currentPromoteEligibility(),
      notes: state.promoteNotes,
      origin: state.promoteNotesOrigin,
    })
  ) {
    state.promoteNotes = CANONICAL_PROMOTE_NOTES;
    state.promoteNotesOrigin = "default";
  }
}

function applyVerifyNotesIfNeeded() {
  if (
    shouldApplyVerifyNotesDefault({
      alreadyVerified:
        normalizeReviewStatus(
          state.review?.review_status ?? state.queueRow?.review_status,
        ) === "VERIFIED",
      verificationEligible: currentVerifyEligibility(),
      notes: state.verifyNotes,
      origin: state.verifyNotesOrigin,
    })
  ) {
    state.verifyNotes = CANONICAL_VERIFY_NOTES;
    state.verifyNotesOrigin = "default";
  }
}

function fallbackCopyText(text) {
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  const ok = document.execCommand("copy");
  ta.remove();
  if (!ok) throw new Error("Copy failed.");
}

async function copyExpectedFilename() {
  const text = state.copyContract?.expected_file_name;
  if (!text) {
    showToast("No expected filename to copy.", "error");
    return;
  }
  await copyTextWithToast(text);
}

async function copyTextWithToast(text) {
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      fallbackCopyText(text);
    }
    showToast("Expected filename copied.", "success");
  } catch {
    try {
      fallbackCopyText(text);
      showToast("Expected filename copied.", "success");
    } catch {
      showToast("Copy failed.", "error");
    }
  }
}

async function ensureCopyContract(extension) {
  const ext = String(extension || "").toLowerCase();
  const current = state.copyContract;
  if (
    current &&
    !state.copyContractError &&
    Number(current.product_id) === Number(state.selectedProductId) &&
    current.document_purpose === DOCUMENT_PURPOSE.APPROVED_PRODUCT_COPY &&
    current.extension === ext &&
    current.expected_file_name &&
    current.expected_storage_path
  ) {
    return current;
  }
  try {
    const row = await fetchDocumentUploadContract({
      productId: state.selectedProductId,
      documentPurpose: DOCUMENT_PURPOSE.APPROVED_PRODUCT_COPY,
      extension: ext,
    });
    if (!row?.expected_file_name || !row?.expected_storage_path) {
      state.copyContract = null;
      state.copyContractError = EVIDENCE_CONTRACT_UNAVAILABLE;
      return null;
    }
    state.copyContract = row;
    state.copyContractError = "";
    return row;
  } catch (err) {
    state.copyContract = null;
    state.copyContractError = userMessageForError(err) || EVIDENCE_CONTRACT_UNAVAILABLE;
    return null;
  }
}

async function syncCopyContractAfterWorkspace() {
  // the legacy upload contract is only ever asked for by the legacy screen (a server that has not been migrated); the migrated server refuses it
  if (state.docMode !== "legacy") return;
  const file = state.copyPick?.file;
  if (file) {
    const ext = evidenceFileExtension(file);
    if (!ext || !evidenceFileTypeMatchesExtension(file)) return;
    await ensureCopyContract(ext);
    return;
  }
  if (state.copyContract?.expected_file_name && state.copyContract?.expected_storage_path) return;
  await ensureCopyContract("pdf");
}

async function pickCopyFile(file) {
  if (!file) return;
  if (state.docMode === "canonical") { await pickCanonicalCopyFile(file); return; }
  if (state.docMode !== "legacy") return;
  const check = validateEvidenceFile(file);
  if (!check.ok) {
    state.copyPick = { file: null, error: check.error };
    renderEvidence();
    return;
  }
  const ext = evidenceFileExtension(file);
  if (!ext) {
    state.copyPick = { file, error: EVIDENCE_EXTENSION_REQUIRED_COPY };
    renderEvidence();
    return;
  }
  if (!evidenceFileTypeMatchesExtension(file)) {
    state.copyPick = { file, error: EVIDENCE_MIME_EXTENSION_MISMATCH_COPY };
    renderEvidence();
    return;
  }
  const contract = await ensureCopyContract(ext);
  if (!contract?.expected_file_name || !contract?.expected_storage_path) {
    state.copyPick = {
      file,
      error: state.copyContractError || EVIDENCE_CONTRACT_UNAVAILABLE,
    };
    renderEvidence();
    return;
  }
  if (!evidenceFileNameMatchesExpected(file.name, contract.expected_file_name)) {
    state.copyPick = { file, error: EVIDENCE_FILENAME_RENAME_COPY };
    renderEvidence();
    return;
  }
  state.copyPick = { file, error: "" };
  renderEvidence();
}

async function uploadSelectedCopy() {
  if (state.docMode === "canonical") { await uploadCanonicalCopy(); return; }
  if (state.docMode !== "legacy") return;
  const file = state.copyPick?.file;
  const check = validateEvidenceFile(file);
  if (!check.ok) {
    state.copyPick = { file, error: check.error };
    renderEvidence();
    return;
  }
  const ext = evidenceFileExtension(file);
  if (!ext) {
    state.copyPick = { file, error: EVIDENCE_EXTENSION_REQUIRED_COPY };
    renderEvidence();
    return;
  }
  if (!evidenceFileTypeMatchesExtension(file)) {
    state.copyPick = { file, error: EVIDENCE_MIME_EXTENSION_MISMATCH_COPY };
    renderEvidence();
    return;
  }
  const contract = await ensureCopyContract(ext);
  if (!governedCopyUploadReady({ file, contract })) {
    const error = !evidenceFileTypeMatchesExtension(file)
      ? EVIDENCE_MIME_EXTENSION_MISMATCH_COPY
      : !contract?.expected_storage_path
        ? state.copyContractError || EVIDENCE_CONTRACT_UNAVAILABLE
        : evidenceFileNameMatchesExpected(file.name, contract.expected_file_name)
          ? state.copyContractError || EVIDENCE_CONTRACT_UNAVAILABLE
          : EVIDENCE_FILENAME_RENAME_COPY;
    state.copyPick = { file, error };
    renderEvidence();
    return;
  }
  const path = contract.expected_storage_path;
  await runMutation(async () => {
    await uploadApprovedProductCopyObject(path, file, file.type);
    try {
      const sha = await hashFileSha256(file);
      await registerApprovedProductCopy({
        productId: state.selectedProductId,
        storageBucket: EVIDENCE_BUCKET,
        storagePath: path,
        originalFileName: file.name,
        mimeType: file.type,
        fileSizeBytes: file.size,
        contentSha256: sha,
        mappingNotes: null,
      });
    } catch (err) {
      await removeApprovedProductCopyObject(path);
      throw err;
    }
    state.copyPick = null;
    showToast("Approved Product Copy registered.", "success");
    await reloadSelected();
  });
}

async function openCurrentCopy() {
  const path = state.copy?.storage_path;
  if (!path) return;
  try {
    const url = await signedApprovedProductCopyUrl(path, 60);
    if (!url) throw new Error("Could not open copy.");
    window.open(url, "_blank", "noopener");
  } catch (err) {
    toastError(err);
  }
}

// ---- canonical approved product copy (EA-CANON Stage 2). The lifecycle itself lives in eaushadhi-documents.js; this is only the screen. ----
function documentApi_storage() {
  return {
    upload: async (path, file, opts) => {
      const { data, error } = await supabase.storage.from(EVIDENCE_BUCKET).upload(path, file, opts);
      if (error) throw error;
      return data;
    },
    remove: (path) => supabase.storage.from(EVIDENCE_BUCKET).remove([path]),
  };
}

const documentApi = createDocumentApi({
  rpc: (name, args) => supabase.rpc(name, args),
  invokeFunction: (name, body) => supabase.functions.invoke(name, { body }),
  storage: documentApi_storage(),
  sha256: (file) => hashFileSha256(file),
});

const qcRegisterApi = createQcRegisterApi({
  rpc: (name, args) => supabase.rpc(name, args),
  invokeFunction: (name, body) => supabase.functions.invoke(name, { body }),
  storage: documentApi_storage(),
  sha256: (file) => hashFileSha256(file),
});
/** The approved, registered and byte-checked stability report of one study, read back from storage for the portal upload. */
async function qcPortalReportFile(preparationId) {
  const study = (qcRegisterUi.state.data?.state?.studies || []).find((x) => x.preparation_id === preparationId);
  const report = study?.latest_report;
  const path = report && reportStoragePath(qcRegisterUi.state.productId, preparationId, report);
  if (!path) throw new Error("This study has no checked report to attach.");
  const { data, error } = await supabase.storage.from(EVIDENCE_BUCKET).download(path);
  if (error) throw error;
  return { name: report.expected_file_name, bytes: new Uint8Array(await data.arrayBuffer()) };
}
const qcPortalPanel = createQcPortalPanel({
  available: () => workerApiAvailable(),
  preflight: (productId, jwt, draft) => readQcFillPreflight(productId, jwt, draft),
  execute: (productId, jwt, command) => executeQcPrepRun(productId, jwt, command),
  token: () => sessionAccessToken(),
  reportFile: qcPortalReportFile,
  confirm: (options) => openQcConfirm(options),
  canWrite: () => canWrite(),
  connected: () => portalConnected(),
  errorText: (error) => userMessageForError(error),
  repaint: () => qcRegisterUi.paintPortal(),
});
const qcRegisterUi = createQcRegisterUi({
  api: qcRegisterApi,
  portal: qcPortalPanel,
  portalRule: () => ({ notNeeded: qcEntryNotNeeded(), accessSought: shelfLifeAccessSought() }),
  onOpenReport: openEvidenceFile,
  host: () => $("tab-qc"),
  canWrite: () => canWrite(),
  toast: (message, kind) => showToast(message, kind),
  approvalBlock: (preparationId) => stageGate("qc", preparationId)?.userMessage || "",
  onChanged: () => {
    // who saved last decides who may approve
    void refreshStageReview().then(() => qcRegisterUi.repaint());
    state.docLoadedFor = null;
    // reopening or approving a study can change where the product stands
    void loadPortalStatus(state.selectedProductId).then(() => { syncProductLock(); programme?.paintWorkspace(); });
    // these writes do not go through the review calls, so the Overview has to be told to read the product again
    programme?.onLegacyWrite({ productId: state.selectedProductId });
  },
  onLoaded: () => programme?.paintWorkspace(),
  onOpenDocuments: () => selectWorkflowTab("evidence", { focusTab: true }),
  confirmDiscard: () => openQcConfirm({ title: "Unsaved study changes", message: "You have unsaved changes to this study. Discard them?", okLabel: "Discard changes", cancelLabel: "Keep editing", returnFocus: "qcRegister", idPrefix: "qcDiscardConfirm" }),
});

async function startStabilityStudy(productId) {
  const data = await qcRegisterApi.load(productId);
  if (!data.preparations.length) {
    const draft = newStudyDraft(data.options, data.state?.product_class);
    await qcRegisterApi.save({ productId, preparationId: null, sourceKey: sourceKeyFor(productId, []), rowVersion: 0, payload: payloadFromDraft(draft, data.options) });
  }
  const probe = await qcRegisterApi.docs.probeDocumentMode(productId);
  return probe.state;
}

const stabilityReportUi = createStabilityReportUi({
  api: documentApi,
  host: () => $("stabilityReportHost"),
  canWrite: () => canWrite(),
  toast: (message, kind) => showToast(message, kind),
  getContext: () => ({ mode: state.docMode, state: state.docState, productId: state.selectedProductId }),
  run: (fn) => runMutation(fn),
  onChanged: async (productId) => {
    state.docLoadedFor = null;
    programme?.onLegacyWrite({ productId });
    if (qcRegisterUi.state.productId === productId) void qcRegisterUi.reload();
    await reloadSelected();
  },
  onOpenQcRegister: () => selectWorkflowTab("qc", { focusTab: true }),
  fileSize: evidenceFileSize,
  // a report belongs to a study: when there is none yet, save the same starting study the QC Register would open with
  startStudy: startStabilityStudy,
  openFile: openEvidenceFile,
});

async function openEvidenceFile(path) {
  try {
    const url = await signedApprovedProductCopyUrl(path, 60);
    if (!url) throw new Error("Could not open the report.");
    window.open(url, "_blank", "noopener");
  } catch (err) {
    toastError(err);
  }
}

function pendingCopyCardHtml() {
  const failed = state.docMode === "unavailable";
  return `<div class="section-card ea-copy-card">
      <div class="ea-copy-head"><div class="ea-copy-title-group"><h3 class="section-title">Approved Product Copy</h3>${chip("neutral", failed ? "Unavailable" : "Checking")}</div></div>
      <p class="ea-copy-sub muted-note" aria-live="polite">${escapeHtml(failed ? (state.docNotice || "The document status could not be loaded. Reload the page.") : "Checking the document status\u2026")}</p>
    </div>`;
}

const sharedCopyActions = createSharedCopyActions({
  api: documentApi,
  rpc: (name, args) => supabase.rpc(name, args),
  confirm: confirmSharedUpload,
  openFile: openEvidenceFile,
  startStudy: (productId) => startStabilityStudy(productId),
  canWrite: () => canWrite(),
  toast: (message, kind) => showToast(message, kind),
  onChanged: (productId) => {
    state.docLoadedFor = null;
    if (productId) programme?.onLegacyWrite({ productId });
    if (productId && state.selectedProductId === productId) void reloadSelected();
  },
});

function confirmSharedUpload({ title, message, okLabel, choices }) {
  return openQcConfirm({ title, message, okLabel, choices, cancelLabel: "Cancel", idPrefix: "eaSharedCopyConfirm" });
}

const APPROVED_COPY_INFO = "The approved copy the portal asks for on Product Details. PDF, 2 MB or smaller. The app gives the file its official name, so a file with any name can be chosen.";
const SHARED_COPY_INFO = " This product is classical: one copy serves every product under its heading. Approved or submitted products keep the copy they have.";

function canonicalCopyCardHtml({ copy, pick, desc, copyChip, canUpload, hasCopy }) {
  const maxMb = Math.floor((Number(state.docState?.limits?.max_bytes) || 2097152) / 1048576);
  const sub = pick?.file
    ? `${hasCopy ? "Replace with" : "Selected"} ${displayText(pick.file.name)} / ${formatFileSize(pick.file.size)}`
    : hasCopy && copy
      ? `${displayText(copy.original_file_name)} / ${formatFileSize(copy.file_size_bytes)}`
      : `PDF only, up to ${maxMb} MB`;
  const frozenNote = desc.frozen
    ? `<p class="ea-copy-sub muted-note" aria-live="polite">Uploads are paused for a few minutes while the document system is being switched over.${desc.canVerify ? " You can check this file now." : ""}</p>`
    : "";
  let actions;
  if (pick?.file) {
    actions = docButton("btnUploadCopy", "Upload copy", "upload", { primary: true, attrs: ` data-edit-action="true"${canUpload ? "" : ` data-force-disabled="true"`}` })
      + docButton("btnCancelCopy", "Cancel", "cancel");
  } else {
    const checkBtn = desc.canVerify ? docButton("btnCheckCopy", "Check file", "check", { primary: true, attrs: ` data-edit-action="true"` }) : "";
    const openBtn = hasCopy ? docButton("btnOpenCopy", "Open copy", "open") : "";
    const chooseBtn = docButton("btnChooseCopy", hasCopy ? "Replace copy" : "Choose file", hasCopy ? "replace" : "choose", { attrs: ` data-edit-action="true"${desc.canUpload ? "" : ` data-force-disabled="true"`}` });
    actions = `${checkBtn}${openBtn}${chooseBtn}`;
  }
  // a finished file needs no sentence: the chip already says so
  const detail = desc.tone === "success" ? "" : `<p class="ea-copy-sub muted-note">${escapeHtml(desc.detail)}</p>`;
  const shared = state.docState?.shared_copy || null;
  let sharedNote = "";
  if (shared) {
    const earlier = shared.this_product_locked && shared.heading_copy_waiting ? " This product keeps its earlier copy because it is approved." : "";
    sharedNote = `<p class="ea-copy-sub muted-note">Shared by ${Number(shared.products)} product${Number(shared.products) === 1 ? "" : "s"} under ${escapeHtml(shared.heading)}.${earlier}</p>`;
    // a locked product never starts a replacement; an open one can also take the heading's copy
    if (shared.this_product_locked) actions = hasCopy ? docButton("btnOpenCopy", "Open copy", "open") : "";
    else if (shared.heading_copy_waiting && !pick?.file && canWrite()) actions = docButton("btnUseHeadingCopy", "Use heading copy", "join", { attrs: ` data-edit-action="true"` }) + actions;
  }
  return `<div class="section-card ea-copy-card">
      <div class="ea-copy-head">
        <div class="ea-copy-title-group"><h3 class="section-title">Approved product copy</h3>${docInfo("Approved product copy", APPROVED_COPY_INFO + (shared ? SHARED_COPY_INFO : ""))}${copyChip}</div>
        <div class="ea-copy-actions">${actions}</div>
      </div>
      <p class="ea-copy-sub muted-note ea-doc-file">${escapeHtml(sub)}</p>
      ${detail}
      ${sharedNote}
      ${frozenNote}
      ${pick?.error ? `<p class="ea-copy-sub muted-note ea-autosave is-failed" aria-live="polite">${escapeHtml(pick.error)}</p>` : ""}
      ${state.docNotice ? `<p class="ea-copy-sub muted-note" aria-live="polite">${escapeHtml(state.docNotice)}</p>` : ""}
      <input id="fldCopyFile" class="ea-copy-file" type="file" accept="application/pdf,.pdf" hidden data-edit-action="true" />
    </div>`;
}

function queueDocumentStateLoad() {
  const productId = state.selectedProductId;
  if (!productId || access.canView !== true || state.docLoading || state.docLoadedFor === productId) return;
  state.docLoading = true;
  const request = ++state.docRequest;
  queueMicrotask(() => { void loadDocumentState(productId, request); });
}

async function loadDocumentState(productId, request) {
  try {
    const probe = await documentApi.probeDocumentMode(productId);
    if (request !== state.docRequest || state.selectedProductId !== productId) return;
    state.docMode = probe.mode;
    state.docState = probe.state || null;
    state.docNotice = probe.mode === "unavailable" ? "The document status could not be loaded. Reload the page." : "";
    state.docLoadedFor = productId;
    if (probe.mode === "legacy") await ensureCopyContract("pdf");
  } finally {
    if (request === state.docRequest) state.docLoading = false;
    if (state.selectedProductId === productId && state.tab === "evidence") renderEvidence();
    else if (state.selectedProductId === productId) programme?.paintWorkspace();
  }
}

async function pickCanonicalCopyFile(file) {
  const error = validateDocumentFile(file, state.docState?.limits);
  state.copyPick = { file: error ? null : file, error };
  renderEvidence();
}

async function uploadCanonicalCopy() {
  const file = state.copyPick?.file;
  const productId = state.selectedProductId;
  const error = validateDocumentFile(file, state.docState?.limits);
  if (error) { state.copyPick = { file: null, error }; renderEvidence(); return; }
  const shared = state.docState?.shared_copy;
  if (shared && !(await confirmSharedUpload({ title: "Upload approved copy", message: confirmUploadText(shared), okLabel: "Upload" }))) return;
  if (state.selectedProductId !== productId) return;
  await runMutation(async () => {
    const result = await documentApi.uploadApprovedCopy({ productId, file, documentState: state.docState, isCurrent: () => state.selectedProductId === productId });
    if (result.abandoned) return;
    state.docNotice = result.message || "";
    if (result.ok) state.copyPick = null;
    showToast(result.message || "Done.", result.ok ? "success" : "error");
    state.docLoadedFor = null;
    programme?.onLegacyWrite({ productId });
    await reloadSelected();
  });
}

async function checkCanonicalCopy() {
  const productId = state.selectedProductId;
  const reservationId = state.docState?.approved_copy?.latest?.reservation_id;
  if (!reservationId) return;
  await runMutation(async () => {
    const result = await documentApi.verifyDocument({ productId, reservationId });
    state.docNotice = result.message || "";
    showToast(result.message || "Done.", result.ok && result.verified ? "success" : "error");
    state.docLoadedFor = null;
    programme?.onLegacyWrite({ productId });
    await reloadSelected();
  });
}

function applyQueueFilterChange() {
  renderLenses();
  renderQueue({ resetChunk: true });
}

function handleCompositionLineChange(event) {
  const el = event.target;
  const lineId = el.dataset.lineId;
  const key = el.dataset.draftKey;
  if (!lineId || !key) return false;
  const row = state.lines.find((item) => idsEqual(item.source_composition_line_id, lineId));
  const draft = state.lineDrafts.get(String(lineId));
  if (!draft) return true;
  if (!row || isVerifiedStatus(row.review_status)) {
    el.value = key === "reviewNotes" ? splitLineNotes(draft.reviewNotes).own : draft[key] || "";
    return true;
  }
  draft[key] = key === "reviewNotes" ? [...splitLineNotes(draft.reviewNotes).history, el.value].filter(Boolean).join("\n") : optionId(el.value);
  const spec = portalFieldSpecs().find((item) => item.draftKey === key);
  if (row && spec) {
    const chipEl = document.querySelector(`[data-prov-for="${lineId}-${key}"]`);
    if (chipEl) {
      const provenance = resolveFieldProvenance({
        reviewStatus: row.review_status,
        selectedId: draft[key],
        suggestedId: row[spec.suggestedKey],
        suggestionBasis: row.suggestion_basis,
        fieldKey: SUGGESTION_FIELD_KEYS[spec.domain],
      });
      chipEl.dataset.provenance = provenance;
      chipEl.innerHTML = `<span aria-hidden="true">✦</span> ${escapeHtml(provenanceLabel(provenance))}`;
    }
  }
  if (key !== "reviewNotes") queueLineAutosave(lineId, true);
  syncLineVerifyUi(lineId);
  return true;
}

function handleCompositionLineInput(event) {
  const el = event.target;
  if (el.dataset.draftKey !== "reviewNotes") return false;
  const lineId = el.dataset.lineId;
  const row = state.lines.find((item) => idsEqual(item.source_composition_line_id, lineId));
  const draft = state.lineDrafts.get(String(lineId));
  if (!row || isVerifiedStatus(row.review_status)) {
    if (draft) el.value = normalizeReviewNotesForDisplay(draft.reviewNotes || "");
    return true;
  }
  if (draft) draft.reviewNotes = [...splitLineNotes(draft.reviewNotes).history, el.value].filter(Boolean).join("\n");
  patchAutosaveEl(`line-save-${lineId}`, "unsaved");
  queueLineAutosave(lineId, false);
  syncLineSaveReviewUi(lineId);
  return true;
}

function handleCompositionLineFocusout(event) {
  const el = event.target;
  if (el.dataset.draftKey !== "reviewNotes") return false;
  const lineId = el.dataset.lineId;
  const row = state.lines.find((item) => idsEqual(item.source_composition_line_id, lineId));
  if (!row || isVerifiedStatus(row.review_status)) return true;
  flushDebounced(autosaveTimers, `line:${lineId}`);
  void autosaveLine(lineId).then(() => syncLineSaveReviewUi(lineId));
  return true;
}

function handleCompositionLineClick(event) {
  const saveReview = event.target.closest("[data-line-save]");
  const verify = event.target.closest("[data-line-verify]");
  const resolve = event.target.closest("[data-source-resolve]");
  const correct = event.target.closest("[data-source-correct]");
  const reopen = event.target.closest("[data-line-reopen]");
  const reconcile = event.target.closest("[data-line-reconcile]");
  const remove = event.target.closest("[data-line-remove]");
  const setReference = event.target.closest("[data-set-reference]");
  if (!(saveReview || verify || resolve || correct || reopen || reconcile || remove || setReference)) return false;
  if (saveReview) void submitLine(saveReview.dataset.lineSave, false);
  else if (verify) void submitLine(verify.dataset.lineVerify, true);
  else if (resolve) openSourceResolve(resolve.dataset.sourceResolve, resolve);
  else if (correct) openSourceCorrect(correct.dataset.sourceCorrect, correct);
  else if (remove) openRemoveLine(remove.dataset.lineRemove, remove);
  else if (setReference) {
    void openReferenceWindow(setReference, setReference.dataset.setReference);
  }
  else if (reopen) openReopen("line", reopen, reopen.dataset.lineReopen);
  else if (reconcile) openPostEntryReconcile(reconcile.dataset.lineReconcile, reconcile);
  return true;
}

function wireEvents() {
  installHoverHints(document);
  mountModuleActionIcons({
    home: $("homeBtn"),
  });
  onWorkerStatus((status) => {
    state.workerStatus = status;
    syncWorkerToolbarUi();
    refreshReadinessIfActive();
  });
  void getWorkerStatus().then((status) => {
    if (status?.state) state.workerStatus = status;
    syncWorkerToolbarUi();
  });
  $("eaWorkerToolbar")?.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target : event.target?.parentElement;
    if (!target) return;
    if (target.closest("#btnWorkerMenuTrigger")) {
      event.preventDefault();
      event.stopPropagation();
      closeReferenceDictionaryFilterMenu();
      toggleWorkerMenu();
      return;
    }
    const action = target.closest("button");
    if (!action || action.disabled || action.getAttribute("aria-disabled") === "true") return;
    const id = action.id;
    if (id === "btnWorkerConnect" || id === "btnWorkerRecheckLogin" || id === "btnWorkerStop" || id === "btnWorkerCapture" || id === "btnWorkerOpenCapture") {
      closeWorkerMenu();
    }
    if (id === "btnWorkerConnect") void submitWorkerConnect();
    if (id === "btnWorkerRecheckLogin") void submitWorkerRecheckLogin();
    if (id === "btnWorkerStop") void submitWorkerStop();
    if (id === "btnWorkerCapture") void submitWorkerCapture();
    if (id === "btnWorkerOpenCapture") void submitWorkerOpenCapture();
  });
  document.addEventListener("click", (event) => {
    if (!workerMenuOpen) return;
    const toolbar = $("eaWorkerToolbar");
    const node = event.target instanceof Element ? event.target : event.target?.parentElement;
    if (toolbar && node && toolbar.contains(node)) return;
    closeWorkerMenu();
  });
  $("referenceDictionaryFilterBtn")?.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    toggleReferenceDictionaryFilterMenu();
  });
  $("referenceDictionaryFilterMenu")?.addEventListener("change", (event) => {
    const field = event.target.closest("[data-reference-filter]");
    if (field) setReferenceDictionaryFilter(field.dataset.referenceFilter, field.value);
  });
  $("referenceDictionaryFilterMenu")?.addEventListener("click", (event) => {
    if (event.target.closest("[data-reference-filter-close]")) closeReferenceDictionaryFilterMenu({ restoreFocus: true });
    if (event.target.closest("[data-reference-filter-clear]")) clearReferenceDictionaryFilter();
  });
  $("referenceDictionaryChips")?.addEventListener("click", (event) => {
    const chipButton = event.target.closest("[data-reference-chip]");
    if (chipButton) clearReferenceDictionaryFilter(chipButton.dataset.referenceChip);
  });
  document.addEventListener("click", (event) => {
    if (!referenceDictionaryFilterMenuOpen) return;
    const control = event.target instanceof Element
      ? event.target.closest(".reference-dictionary-filter-control")
      : null;
    if (!control) closeReferenceDictionaryFilterMenu();
  });
  document.addEventListener("keydown", (event) => {
    if (!referenceDictionaryFilterMenuOpen) return;
    if (event.key === "Escape") {
      event.preventDefault();
      closeReferenceDictionaryFilterMenu({ restoreFocus: true });
      return;
    }
  });
  document.addEventListener("keydown", (event) => {
    if (!workerMenuOpen) return;
    if (event.key === "Escape") {
      event.preventDefault();
      closeWorkerMenu({ restoreFocus: true });
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const items = [...$("eaWorkerMenu").querySelectorAll('.ea-worker-menuitem:not([hidden]):not(:disabled):not([aria-disabled="true"])')];
    if (!items.length) return;
    event.preventDefault();
    const current = items.indexOf(document.activeElement);
    const direction = event.key === "ArrowDown" ? 1 : -1;
    items[(current + direction + items.length) % items.length].focus();
  });
  window.addEventListener("resize", () => {
    if (workerMenuOpen) positionWorkerMenu();
    if ($("compositionFilterDrawer")?.hidden === false) placeCompositionFilterPopover();
    if (state.compositionModalLineId) placeCompositionLinePanel();
  });
  $("homeBtn")?.addEventListener("click", async () => {
    if (!(await confirmLeaveDirty("homeBtn"))) return;
    await flushDetailsAutosave();
    await flushClassificationAutosave();
    await flushAllLineAutosaves();
    await flushActionsAutosave();
    programme?.clearOnSignOut();
    Platform.goHome();
  });
  $("worklistRefresh")?.addEventListener("click", () => void loadReviewHome().then(() => programme?.onWorklistShown()).catch(toastError));
  $("worklistTabs")?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-worklist-queue]");
    if (!button) return;
    state.worklistQueue = button.dataset.worklistQueue;
    rememberWorklistQueue(state.worklistQueue);
    renderWorklist({ resetChunk: true });
  });
  $("worklistFilterBtn")?.addEventListener("click", () => {
    const drawer = $("worklistFilterDrawer");
    if (!drawer) return;
    setWorklistFiltersOpen(drawer.hidden);
  });
  $("worklistFilterDrawer")?.addEventListener("click", (event) => {
    if (event.target === $("worklistFilterDrawer")) setWorklistFiltersOpen(false);
  });
  $("worklistCategory")?.addEventListener("change", refreshChildClassificationDrafts);
  $("worklistSubcategory")?.addEventListener("change", () => {
    const category = $("worklistCategory")?.value || "all";
    const subcategory = $("worklistSubcategory")?.value || "all";
    setLevelSelect(
      $("worklistGroup"),
      filterWorklistRows(queueWorklistRows(), { category, subcategory }),
      "group",
      $("worklistGroup")?.value || "all",
    );
  });
  $("worklistFilterApply")?.addEventListener("click", () => {
    state.worklistCategory = $("worklistCategory")?.value || "all";
    state.worklistSubcategory = $("worklistSubcategory")?.value || "all";
    state.worklistGroup = $("worklistGroup")?.value || "all";
    state.worklistBlocked = $("worklistBlocked")?.checked === true;
    setWorklistFiltersOpen(false);
    renderWorklist({ resetChunk: true });
  });
  $("worklistFilterClear")?.addEventListener("click", () => {
    state.worklistCategory = "all";
    state.worklistSubcategory = "all";
    state.worklistGroup = "all";
    state.worklistBlocked = false;
    renderWorklist({ resetChunk: true });
  });
  $("worklistSearch")?.addEventListener("input", (event) => {
    window.clearTimeout(worklistSearchTimer);
    const value = event.target.value || "";
    worklistSearchTimer = window.setTimeout(() => {
      state.worklistQuery = value;
      syncWorklistFilterControls();
      renderWorklist({ resetChunk: true });
    }, 180);
  });
  $("worklistSearch")?.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    if (safeText(state.worklistQuery)) {
      $("worklistSearch").value = "";
      state.worklistQuery = "";
      renderWorklist({ resetChunk: true });
      return;
    }
    $("worklistSearch").blur();
    const row = worklistRowEls()[0];
    (row || $("worklistFilterBtn"))?.focus();
  });
  $("worklistSearchClear")?.addEventListener("click", () => {
    const search = $("worklistSearch");
    if (search) search.value = "";
    state.worklistQuery = "";
    renderWorklist({ resetChunk: true });
    $("worklistSearch")?.focus();
  });
  $("worklistTableWrap")?.addEventListener("scroll", () => {
    saveWorklistScroll();
    appendWorklistChunk();
  }, { passive: true });
  $("worklistBody")?.addEventListener("click", (event) => {
    const row = event.target.closest("tr.queue-row[data-product-id]");
    if (!row) return;
    openWorklistModal(row.dataset.productId);
  });
  $("worklistBody")?.addEventListener("keydown", (event) => {
    if (isEditableKeyboardTarget(event.target)) return;
    const row = event.target.closest("tr.queue-row[data-product-id]");
    if (!row) return;
    const rows = worklistRowEls();
    const current = rows.indexOf(row);
    if (current < 0) return;
    if (event.key === "Enter") {
      event.preventDefault();
      openWorklistModal(row.dataset.productId);
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      let rowsNow = rows;
      let next = nextRovingIndex(current, rowsNow.length, event.key, { wrap: false });
      if (event.key === "ArrowDown" && next === current && appendWorklistChunk({ force: true })) {
        rowsNow = worklistRowEls();
        next = current + 1;
      }
      if (rowsNow[next]) focusWorklistRow(rowsNow[next].dataset.productId);
    }
  });
  $("backToQueueBtn")?.addEventListener("click", backToQueue);
  $("referenceDictionarySearch")?.addEventListener("input", (event) => {
    state.referenceDictionary.search = event.target.value || "";
    renderReferenceDictionary();
  });
  $("referenceDictionaryPanel")?.addEventListener("click", (event) => {
    const sourceRow = event.target.closest("tr[data-reference-source]");
    if (!sourceRow) return;
    const row = state.referenceDictionary.rows.find((item) => item.source_reference_text === sourceRow.dataset.referenceSource);
    if (row) void openReferenceReview(row, sourceRow).catch(toastError);
  });
  $("queueSearch")?.addEventListener("input", (event) => {
    const value = event.target.value || "";
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.queueView.search = value;
      syncSearchClear();
      applyQueueFilterChange();
    }, 180);
  });
  $("queueSearch")?.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    if (safeText(state.queueView.search)) {
      $("queueSearch").value = "";
      state.queueView.search = "";
      syncSearchClear();
      applyQueueFilterChange();
      return;
    }
    $("queueSearch").blur();
    const firstLens = $("reviewLenses")?.querySelector('button[tabindex="0"]');
    (firstLens || visibleQueueRowEls()[0] || $("homeBtn"))?.focus();
  });
  $("queueSearchClear")?.addEventListener("click", () => {
    $("queueSearch").value = "";
    state.queueView.search = "";
    syncSearchClear();
    applyQueueFilterChange();
    $("queueSearch")?.focus();
  });
  $("reviewLenses")?.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-review-lens]");
    if (!btn) return;
    state.queueView.reviewLens = btn.dataset.reviewLens || "all";
    applyQueueFilterChange();
  });
  $("reviewLenses")?.addEventListener("keydown", (event) => {
    handleRovingKey(event, $("reviewLenses"), {
      onActivate: (btn) => {
        state.queueView.reviewLens = btn.dataset.reviewLens || "all";
        applyQueueFilterChange();
        $("reviewLenses")?.querySelector(`[data-review-lens="${state.queueView.reviewLens}"]`)?.focus();
      },
    });
  });
  $("systemLenses")?.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-system-lens]");
    if (!btn) return;
    state.queueView.systemLens = btn.dataset.systemLens || "all";
    applyQueueFilterChange();
  });
  $("systemLenses")?.addEventListener("keydown", (event) => {
    handleRovingKey(event, $("systemLenses"), {
      onActivate: (btn) => {
        state.queueView.systemLens = btn.dataset.systemLens || "all";
        applyQueueFilterChange();
        $("systemLenses")?.querySelector(`[data-system-lens="${state.queueView.systemLens}"]`)?.focus();
      },
    });
  });
  $("classLenses")?.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-class-lens]");
    if (!btn) return;
    state.queueView.classLens = btn.dataset.classLens || "all";
    applyQueueFilterChange();
  });
  $("classLenses")?.addEventListener("keydown", (event) => {
    handleRovingKey(event, $("classLenses"), {
      onActivate: (btn) => {
        state.queueView.classLens = btn.dataset.classLens || "all";
        applyQueueFilterChange();
        $("classLenses")?.querySelector(`[data-class-lens="${state.queueView.classLens}"]`)?.focus();
      },
    });
  });
  $("queueTableWrap")?.addEventListener(
    "scroll",
    () => {
      state.queueView.scrollTop = $("queueTableWrap")?.scrollTop || 0;
      appendQueueChunk();
    },
    { passive: true },
  );
  $("queueTbody")?.addEventListener("click", (event) => {
    const row = event.target.closest("[data-product-id]");
    if (!row) return;
    openProduct(row.dataset.productId, row);
  });
  $("queueTbody")?.addEventListener("keydown", (event) => {
    if (isEditableKeyboardTarget(event.target)) return;
    const row = event.target.closest("tr.queue-row[data-product-id]");
    if (!row) return;
    const rows = visibleQueueRowEls();
    const current = rows.indexOf(row);
    if (current < 0) return;
    if (event.key === "Enter") {
      event.preventDefault();
      openProduct(row.dataset.productId, row);
      return;
    }
    if (event.key === " ") {
      event.preventDefault();
      focusQueueRow(row.dataset.productId);
      return;
    }
    if (event.key === "Home") {
      event.preventDefault();
      if (rows[0]) focusQueueRow(rows[0].dataset.productId);
      return;
    }
    if (event.key === "End") {
      event.preventDefault();
      appendQueueChunk({ force: true });
      const nextRows = visibleQueueRowEls();
      const last = nextRows[nextRows.length - 1];
      if (last) focusQueueRow(last.dataset.productId);
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const next = nextRovingIndex(current, rows.length, event.key, { wrap: false });
      if (rows[next]) focusQueueRow(rows[next].dataset.productId);
    }
  });
  $("workspaceTabs")?.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-tab]");
    if (!btn) return;
    selectWorkflowTab(btn.dataset.tab);
  });
  // Bundle A A3: a partly visible tab is not scrolled by focus alone, which cut its focus ring at the strip edge.
  $("workspaceTabs")?.addEventListener("focusin", (event) => {
    const step = event.target.closest?.(".workflow-step");
    if (step) step.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  });
  $("workspaceTabs")?.addEventListener("keydown", (event) => {
    handleRovingKey(event, $("workspaceTabs"), {
      onActivate: (btn) => selectWorkflowTab(btn.dataset.tab, { focusTab: true }),
    });
  });
  $("tab-composition")?.addEventListener("scroll", (event) => {
    if (state.tab !== "composition" || event.target.id !== "compositionTableScroll") return;
    const scroll = event.target;
    state.compositionView.scrollTop = scroll.scrollTop;
    if (!shouldAppendQueueChunk({
      scrollTop: scroll.scrollTop,
      clientHeight: scroll.clientHeight,
      scrollHeight: scroll.scrollHeight,
    })) return;
    appendCompositionChunk();
  }, { passive: true, capture: true });

  $("btnAddCompositionLine")?.addEventListener("click", (event) => openAddLine(event.currentTarget));
  $("compositionSearch")?.addEventListener("input", (event) => {
    const value = event.target.value || "";
    clearTimeout(compositionSearchTimer);
    compositionSearchTimer = setTimeout(() => {
      state.compositionView.search = value;
      applyCompositionFilterChange();
    }, 180);
  });
  $("compositionFilterBtn")?.addEventListener("click", () => {
    const drawer = $("compositionFilterDrawer");
    if (drawer) setCompositionFiltersOpen(drawer.hidden);
  });
  $("compositionFilterDrawer")?.addEventListener("click", (event) => {
    if (event.target === $("compositionFilterDrawer")) setCompositionFiltersOpen(false);
  });
  $("compositionToolbarActions")?.addEventListener("click", (event) => {
    const setReference = event.target.closest("#btnSetSourceReference");
    if (setReference && !setReference.disabled) void openReferenceWindow(setReference);
  });
  $("compositionSearchClear")?.addEventListener("click", () => {
    $("compositionSearch").value = "";
    state.compositionView.search = "";
    applyCompositionFilterChange();
    $("compositionSearch")?.focus();
  });
  $("btnCloseCompositionFilters")?.addEventListener("click", () => setCompositionFiltersOpen(false));
  $("btnDoneCompositionFilters")?.addEventListener("click", () => setCompositionFiltersOpen(false));
  $("btnClearCompositionFiltersDrawer")?.addEventListener("click", () => {
    clearCompositionFilters();
    syncCompositionFilterControls();
  });
  $("compositionReviewLenses")?.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-comp-review-lens]");
    if (!btn) return;
    state.compositionView.reviewLens = btn.dataset.compReviewLens || "all";
    applyCompositionFilterChange();
  });
  $("compositionReviewLenses")?.addEventListener("keydown", (event) => {
    handleRovingKey(event, $("compositionReviewLenses"), {
      onActivate: (btn) => {
        state.compositionView.reviewLens = btn.dataset.compReviewLens || "all";
        applyCompositionFilterChange();
        $("compositionReviewLenses")
          ?.querySelector(`[data-comp-review-lens="${state.compositionView.reviewLens}"]`)
          ?.focus();
      },
    });
  });
  $("compositionAttentionLenses")?.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-comp-attention-lens]");
    if (!btn) return;
    state.compositionView.attention = btn.dataset.compAttentionLens || "all";
    applyCompositionFilterChange();
  });
  $("compositionAttentionLenses")?.addEventListener("keydown", (event) => {
    handleRovingKey(event, $("compositionAttentionLenses"), {
      onActivate: (btn) => {
        state.compositionView.attention = btn.dataset.compAttentionLens || "all";
        applyCompositionFilterChange();
        $("compositionAttentionLenses")
          ?.querySelector(`[data-comp-attention-lens="${state.compositionView.attention}"]`)
          ?.focus();
      },
    });
  });

  $("tab-details")?.addEventListener("click", (event) => {
    if (event.target.id === "btnVerifyDetails") submitDetails(true);
    if (event.target.id === "btnReopenDetails") openReopen("details", event.target);
    if (event.target.id === "btnVerifyPortalDiseases") void submitPortalText(true);
    if (event.target.id === "btnVerifyClassification") void submitClassification(true);
    if (event.target.id === "btnReopenClassification") openReopen("classification", event.target);
    const boolBtn = event.target.closest("[data-bool-value]");
    if (
      boolBtn
      && state.detailsDraft
      && canEditReviewedSection(state.review?.review_status)
      && !isVerifiedStatus(state.review?.review_status)
    ) {
      const group = boolBtn.closest("[data-bool-key]");
      const key = group?.dataset.boolKey;
      if (key === "combinedRestricted") {
        applyDeclarationChoice(parseBoolButton(boolBtn.dataset.boolValue));
        syncDetailsVerifyUi();
        queueDetailsAutosave(true);
        renderDetails();
        return;
      }
      if (key) {
        state.detailsDraft[key] = parseBoolButton(boolBtn.dataset.boolValue);
        group.querySelectorAll("[data-bool-value]").forEach((el) => {
          const on = el === boolBtn;
          el.setAttribute("aria-checked", String(on));
          el.tabIndex = on ? 0 : -1;
        });
        syncDetailsVerifyUi();
        queueDetailsAutosave(true);
      }
    }
  });
  $("tab-details")?.addEventListener("keydown", (event) => {
    const group = event.target.closest("[data-bool-key][role='radiogroup']");
    if (!group) return;
    handleRovingKey(event, group, {
      onActivate: (btn) => {
        const key = group.dataset.boolKey;
        if (!key || !state.detailsDraft) return;
        if (!canEditReviewedSection(state.review?.review_status)) return;
        if (key === "combinedRestricted") {
          applyDeclarationChoice(parseBoolButton(btn.dataset.boolValue));
          btn.focus();
          syncDetailsVerifyUi();
          queueDetailsAutosave(true);
          renderDetails();
          return;
        }
        state.detailsDraft[key] = parseBoolButton(btn.dataset.boolValue);
        group.querySelectorAll("[data-bool-value]").forEach((el) => {
          const on = el === btn;
          el.setAttribute("aria-checked", String(on));
          el.tabIndex = on ? 0 : -1;
        });
        btn.focus();
        syncDetailsVerifyUi();
        queueDetailsAutosave(true);
      },
    });
  });
  $("tab-details")?.addEventListener("input", (event) => {
    if (state.tab !== "details") return;
    if (event.target.id === "fldClassNotes") {
      if (isVerifiedStatus(state.classification?.review_status)) {
        event.target.value = state.classificationDraft?.reviewNotes || "";
        return;
      }
      syncClassificationDraftFromForm();
      queueClassificationAutosave(false);
      return;
    }
    if (["fldPortalRemarks", "fldPortalShelfmonthRoute"].includes(event.target.id)) {
      syncPortalFieldsDraftFromForm();
      queuePortalFieldsAutosave(false);
      return;
    }
    if (["fldPortalDiseases", "fldPortalDiseasesReason"].includes(event.target.id)) {
      syncPortalTextDraftFromForm();
      if (event.target.id === "fldPortalDiseases") queuePortalTextAutosave(false);
      return;
    }
    if (isVerifiedStatus(state.review?.review_status)) {
      const draft = state.detailsDraft;
      if (!draft) return;
      if (event.target.id === "fldTitle") event.target.value = draft.compositionTitle || "";
      if (event.target.id === "fldDiseases") event.target.value = draft.diseasesConditions || "";
      if (event.target.id === "fldReviewNotes") event.target.value = draft.reviewNotes || "";
      return;
    }
    syncDetailsDraftFromForm();
    if (event.target.id === "fldDiseases") renderActions();
    if (["fldTitle", "fldDiseases", "fldReviewNotes"].includes(event.target.id)) {
      queueDetailsAutosave(false);
    }
  });
  $("tab-details")?.addEventListener("change", (event) => {
    if (state.tab !== "details") return;
    if (event.target.id === "fldClassProductType") {
      if (isVerifiedStatus(state.classification?.review_status)) {
        event.target.value = optionId(state.classificationDraft?.productTypeOptionId) || "";
        return;
      }
      void handleClassificationTypeChange();
      return;
    }
    if (event.target.id === "fldClassCategory" || event.target.id === "fldClassSubtype") {
      if (isVerifiedStatus(state.classification?.review_status)) {
        const draft = state.classificationDraft;
        if (event.target.id === "fldClassCategory") {
          event.target.value = optionId(draft?.productCategoryOptionId) || "";
        } else {
          event.target.value = optionId(draft?.productSubtypeOptionId) || "";
        }
        return;
      }
      syncClassificationDraftFromForm();
      queueClassificationAutosave(true);
      renderDetails();
      return;
    }
    if (event.target.id === "fldPortalShelfmonthRoute") {
      syncPortalFieldsDraftFromForm();
      queuePortalFieldsAutosave(true);
      return;
    }
    if (isVerifiedStatus(state.review?.review_status)) {
      if (event.target.id === "fldPurpose") {
        event.target.value = optionId(state.detailsDraft?.permissionPurposeTermId) || "";
      }
      return;
    }
    syncDetailsDraftFromForm();
    if (event.target.id === "fldPurpose") queueDetailsAutosave(true);
  });
  $("tab-details")?.addEventListener("focusout", (event) => {
    if (event.target.id === "fldClassNotes") {
      void flushClassificationAutosave();
      return;
    }
    if (["fldPortalRemarks", "fldPortalShelfmonthRoute"].includes(event.target.id)) {
      void flushPortalFieldsAutosave();
      return;
    }
    if (["fldTitle", "fldDiseases", "fldReviewNotes"].includes(event.target.id)) {
      void flushDetailsAutosave();
    }
  });

  $("btnVerifyReviewedLines")?.addEventListener("click", openVerifyReviewed);

  $("tab-composition")?.addEventListener("change", (event) => {
    if (handleCompositionLineChange(event)) return;
    const el = event.target;
    const lineId = el.dataset.lineId;
    const key = el.dataset.draftKey;
    if (!lineId || !key) return;
    const row = state.lines.find((item) => idsEqual(item.source_composition_line_id, lineId));
    const draft = state.lineDrafts.get(String(lineId));
    if (!draft) return;
    if (!row || isVerifiedStatus(row.review_status)) {
      el.value =
        key === "reviewNotes"
          ? normalizeReviewNotesForDisplay(draft.reviewNotes || "")
          : draft[key] || "";
      return;
    }
    draft[key] = key === "reviewNotes" ? [...splitLineNotes(draft.reviewNotes).history, el.value].filter(Boolean).join("\n") : optionId(el.value);
    const spec = portalFieldSpecs().find((item) => item.draftKey === key);
    if (row && spec) {
      const chipEl = document.querySelector(`[data-prov-for="${lineId}-${key}"]`);
      if (chipEl) {
        const next = resolveFieldProvenance({
          reviewStatus: row.review_status,
          selectedId: draft[key],
          suggestedId: row[spec.suggestedKey],
          suggestionBasis: row.suggestion_basis,
          fieldKey: SUGGESTION_FIELD_KEYS[spec.domain],
        });
        chipEl.dataset.provenance = next;
        chipEl.innerHTML = `<span aria-hidden="true">✦</span> ${escapeHtml(provenanceLabel(next))}`;
      }
    }
    if (key !== "reviewNotes") queueLineAutosave(lineId, true);
    syncLineVerifyUi(lineId);
  });
  $("tab-composition")?.addEventListener("input", (event) => {
    if (handleCompositionLineInput(event)) return;
    const el = event.target;
    if (el.dataset.draftKey !== "reviewNotes") return;
    const lineId = el.dataset.lineId;
    const row = state.lines.find((item) => idsEqual(item.source_composition_line_id, lineId));
    const draft = state.lineDrafts.get(String(lineId));
    if (!row || isVerifiedStatus(row.review_status)) {
      if (draft) el.value = normalizeReviewNotesForDisplay(draft.reviewNotes || "");
      return;
    }
    if (draft) draft.reviewNotes = [...splitLineNotes(draft.reviewNotes).history, el.value].filter(Boolean).join("\n");
    queueLineAutosave(lineId, false);
    syncLineSaveReviewUi(lineId);
  });
  $("tab-composition")?.addEventListener("focusout", (event) => {
    if (handleCompositionLineFocusout(event)) return;
    const el = event.target;
    if (el.dataset.draftKey !== "reviewNotes") return;
    const lineId = el.dataset.lineId;
    const row = state.lines.find((item) => idsEqual(item.source_composition_line_id, lineId));
    if (!row || isVerifiedStatus(row.review_status)) return;
    flushDebounced(autosaveTimers, `line:${lineId}`);
    void autosaveLine(lineId).then(() => syncLineSaveReviewUi(lineId));
  });
  $("tab-composition")?.addEventListener("click", (event) => void handleClassicalAction(event));
  $("tab-composition")?.addEventListener("change", handleClassicalChoice);
  $("tab-composition")?.addEventListener("click", (event) => {
    const tableRow = event.target.closest("tr.composition-table-row[data-line-id]");
    if (tableRow) {
      state.compositionView.focusedLineId = tableRow.dataset.lineId;
      applyCompositionRowRoving();
      openCompositionLineModal(tableRow.dataset.lineId, tableRow);
      return;
    }
    if (event.target.closest("#btnWorkerCompositionPreview")) {
      void submitWorkerCompositionPreview();
      return;
    }
    if (event.target.closest("#btnWorkerCompositionVerifyStage:not(:disabled)")) {
      void submitWorkerCompositionVerifyStage();
      return;
    }
    if (event.target.closest("#btnWorkerCompositionEnterAll:not(:disabled)")) {
      void submitWorkerCompositionEnterAll();
      return;
    }
    if (event.target.closest("#btnWorkerCompositionStopAll:not(:disabled)") && state.compositionBulk) {
      state.compositionBulk.stopAsked = true;
      renderComposition();
      return;
    }
    const compositionStart = event.target.closest("[data-composition-start-line]");
    if (compositionStart && !compositionStart.disabled) {
      void submitWorkerCompositionStart(compositionStart);
      return;
    }
    if (event.target.id === "btnClearCompositionFilters") {
      clearCompositionFilters();
      return;
    }
    if (handleCompositionLineClick(event)) return;
    const saveReview = event.target.closest("[data-line-save]");
    const verify = event.target.closest("[data-line-verify]");
    const resolve = event.target.closest("[data-source-resolve]");
    const correct = event.target.closest("[data-source-correct]");
    const reopen = event.target.closest("[data-line-reopen]");
    const reconcile = event.target.closest("[data-line-reconcile]");
    if (saveReview) void submitLine(saveReview.dataset.lineSave, false);
    if (verify) submitLine(verify.dataset.lineVerify, true);
    if (resolve) openSourceResolve(resolve.dataset.sourceResolve, resolve);
    if (correct) openSourceCorrect(correct.dataset.sourceCorrect, correct);
    if (reopen) openReopen("line", reopen, reopen.dataset.lineReopen);
    if (reconcile) openPostEntryReconcile(reconcile.dataset.lineReconcile, reconcile);
  });
  $("tab-composition")?.addEventListener("keydown", (event) => {
    if (isEditableKeyboardTarget(event.target)) return;
    const row = event.target.closest("tr.composition-table-row[data-line-id]");
    if (!row) return;
    const rows = visibleCompositionRows();
    const current = rows.indexOf(row);
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openCompositionLineModal(row.dataset.lineId, row);
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const nextIndex = nextRovingIndex(current, rows.length, event.key, { wrap: false });
      if (rows[nextIndex]) focusCompositionRow(rows[nextIndex].dataset.lineId);
    }
  });

  // Pharmacological action cannot be typed or ticked: it follows the diseases chosen on the product.
  $("tab-actions")?.addEventListener("click", (event) => {
    if (event.target.id === "btnReopenActions") {
      openReopen("actions", event.target);
      return;
    }
    if (isVerifiedStatus(state.actionsReviewStatus)) return;
    const copyTrigger = event.target.closest("[data-copy-specify]");
    if (copyTrigger) {
      navigator.clipboard.writeText(copyTrigger.dataset.copySpecify)
        .then(() => showToast("Copied.", "success"))
        .catch(() => showToast("Could not copy. Select the text instead.", "error"));
      return;
    }
    const mapTrigger = event.target.closest("[data-map-disease]");
    if (mapTrigger) {
      addOrMapDisease(mapTrigger.dataset.mapDisease).catch(toastError);
      return;
    }
    if (event.target.id === "btnVerifyActions") {
      state.actionsDraft = actionsShown();
      if (event.target.dataset.mode === "save") saveActionsForReview().catch(toastError);
      else submitActions(true);
    }
  });

  $("tab-evidence")?.addEventListener("change", (event) => {
    if (event.target.id !== "fldCopyFile") return;
    const file = event.target.files?.[0];
    if (!file) return;
    void pickCopyFile(file);
  });
  $("tab-evidence")?.addEventListener("click", (event) => {
    const btn = event.target.closest("button");
    if (!btn) return;
    if (btn.id === "btnCopyExpectedFileName") void copyExpectedFilename();
    if (btn.id === "btnChooseCopy") {
      $("fldCopyFile")?.click();
    }
    if (btn.id === "btnUploadCopy") void uploadSelectedCopy();
    if (btn.id === "btnCheckCopy") void checkCanonicalCopy();
    if (btn.id === "btnCancelCopy") {
      state.copyPick = null;
      renderEvidence();
    }
    if (btn.id === "btnOpenCopy") void openCurrentCopy();
    if (btn.id === "btnUseHeadingCopy") void sharedCopyActions.apply(state.docState?.shared_copy?.heading, state.selectedProductId);
    if (btn.id === "btnReplaceCopy") {
      state.copyPick = { file: null, error: "" };
      renderEvidence();
      requestAnimationFrame(() => $("fldCopyFile")?.click());
    }
  });

  $("tab-readiness")?.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    const id = button?.id || "";
    if (button?.dataset.openTab && !button.disabled) selectWorkflowTab(button.dataset.openTab, { focusTab: true });
    if (id === "btnWorkerCompositionCompare") submitWorkerCompositionPreview();
    if (id === "btnWorkerProductDetailsPreview") submitWorkerProductDetailsPreview();
    if (id === "btnWorkerCompositionEnterAll") void submitWorkerCompositionEnterAll();
    if (id === "btnWorkerCompositionStopAll" && state.compositionBulk) {
      state.compositionBulk.stopAsked = true;
      refreshOverviewCards();
    }
    if (id === "btnWorkerCompositionVerifyStage") void submitWorkerCompositionVerifyStage();
    if (["btnWorkerProductDetailsStart", "btnWorkerProductDetailsResume", "btnWorkerReconcileAmbiguous"].includes(id)) void submitPortalDetails();
    if (id === "btnWorkerRebasePortalProjection") {
      void submitWorkerRebasePortalProjection();
    }
    if (id === "btnWorkerRecoverExactOneIdentity") {
      void submitWorkerRecoverExactOneIdentity();
    }
  });
  $("sourceResolveClose")?.addEventListener("click", closeSourceResolve);
  $("sourceResolveCancel")?.addEventListener("click", closeSourceResolve);
  $("sourceResolveConfirm")?.addEventListener("click", submitSourceResolve);
  $("sourceResolveBackdrop")?.addEventListener("click", (event) => {
    if (event.target.id === "sourceResolveBackdrop") closeSourceResolve();
  });
  $("sourceResolveBody")?.addEventListener("change", (event) => {
    if (event.target.id === "srcConfirmIdentity") {
      state.sourceResolve.confirmIdentity = event.target.checked === true;
      syncSourceResolveConfirm();
    }
    if (event.target.id === "srcConfirmPart") {
      state.sourceResolve.confirmPartUsed = event.target.checked === true;
      syncSourceResolveConfirm();
    }
  });
  $("sourceResolveBody")?.addEventListener("input", (event) => {
    if (event.target.id === "srcResolutionNotes") {
      state.sourceResolve.notes = event.target.value || "";
    }
  });

  $("sourceCorrectClose")?.addEventListener("click", closeSourceCorrect);
  $("sourceCorrectCancel")?.addEventListener("click", closeSourceCorrect);
  $("sourceCorrectConfirm")?.addEventListener("click", submitSourceCorrect);
  $("sourceCorrectBackdrop")?.addEventListener("click", (event) => {
    if (event.target.id === "sourceCorrectBackdrop") closeSourceCorrect();
  });
  $("sourceCorrectBody")?.addEventListener("change", (event) => {
    if (event.target.id === "srcCorrectPart") patchSourceCorrectDraft("raw_part_used", event.target.value);
    if (event.target.id === "srcCorrectUnit") patchSourceCorrectDraft("raw_unit_text", event.target.value);
  });
  $("sourceCorrectBody")?.addEventListener("input", (event) => {
    const id = event.target.id;
    const value = event.target.value;
    if (id === "srcCorrectIngredient") patchSourceCorrectDraft("raw_ingredient_name", value);
    if (id === "srcCorrectScientific") patchSourceCorrectDraft("raw_scientific_name", value);
    if (id === "srcCorrectPart") patchSourceCorrectDraft("raw_part_used", value);
    if (id === "srcCorrectQtyText") patchSourceCorrectDraft("raw_quantity_text", value);
    if (id === "srcCorrectQtyNum") {
      patchSourceCorrectDraft("raw_quantity_value", value);
      patchSourceCorrectDraft("raw_quantity_text", value);
    }
    if (id === "srcCorrectUnit") patchSourceCorrectDraft("raw_unit_text", value);
    if (id === "srcCorrectReason") patchSourceCorrectDraft("correction_reason", value);
  });

  $("reopenClose")?.addEventListener("click", closeReopen);
  $("reopenCancel")?.addEventListener("click", closeReopen);
  $("reopenConfirm")?.addEventListener("click", submitReopen);
  $("eapLockBanner")?.addEventListener("click", (event) => {
    const action = event.target.closest("[data-portal-action]");
    if (action) openPortalAction(action.dataset.portalAction, action);
  });
  $("reopenBackdrop")?.addEventListener("click", (event) => {
    if (event.target.id === "reopenBackdrop") closeReopen();
  });
  $("reopenBody")?.addEventListener("input", (event) => {
    if (event.target.id === "fldReopenReason") state.reopen.reason = event.target.value || "";
    else if (event.target.id === "fldReopenWord") state.reopen.word = event.target.value || "";
    else if (event.target.id === "fldPortalDate") state.reopen.date = event.target.value || "";
    else return;
    const btn = $("reopenConfirm");
    const ok = reopenReady();
    if (btn) {
      btn.disabled = !ok || !canWrite() || state.busy;
      btn.dataset.forceDisabled = ok ? "false" : "true";
    }
  });

  $("postEntryReconcileClose")?.addEventListener("click", closePostEntryReconcile);
  $("postEntryReconcileCancel")?.addEventListener("click", closePostEntryReconcile);
  $("postEntryReconcileConfirm")?.addEventListener("click", submitPostEntryReconcile);
  $("postEntryReconcileBackdrop")?.addEventListener("click", (event) => {
    if (event.target.id === "postEntryReconcileBackdrop") closePostEntryReconcile();
  });
  $("postEntryReconcileBody")?.addEventListener("change", (event) => {
    if (event.target.id !== "fldPostEntryIngredientForm") return;
    state.postEntryReconcile.targetIngredientFormOptionId = optionId(event.target.value);
    syncPostEntryReconcileConfirm();
  });
  $("postEntryReconcileBody")?.addEventListener("input", (event) => {
    if (event.target.id !== "fldPostEntryReconcileReason") return;
    state.postEntryReconcile.reason = event.target.value || "";
    syncPostEntryReconcileConfirm();
  });

  $("verifyReviewedClose")?.addEventListener("click", closeVerifyReviewed);
  $("verifyReviewedCancel")?.addEventListener("click", closeVerifyReviewed);
  $("verifyReviewedConfirm")?.addEventListener("click", submitVerifyReviewed);
  $("verifyReviewedBackdrop")?.addEventListener("click", (event) => {
    if (event.target.id === "verifyReviewedBackdrop") closeVerifyReviewed();
  });

  $("productDetailsConfirmClose")?.addEventListener("click", () => closeProductDetailsConfirm(false));
  $("productDetailsConfirmCancel")?.addEventListener("click", () => closeProductDetailsConfirm(false));
  $("productDetailsConfirmOk")?.addEventListener("click", () => closeProductDetailsConfirm(true));
  $("productDetailsConfirmBackdrop")?.addEventListener("click", (event) => {
    if (event.target.id === "productDetailsConfirmBackdrop") closeProductDetailsConfirm(false);
  });
  $("compositionConfirmClose")?.addEventListener("click", () => closeCompositionConfirm(false));
  $("compositionConfirmCancel")?.addEventListener("click", () => closeCompositionConfirm(false));
  $("compositionConfirmOk")?.addEventListener("click", () => closeCompositionConfirm(true));
  $("compositionConfirmBackdrop")?.addEventListener("click", (event) => {
    if (event.target.id === "compositionConfirmBackdrop") closeCompositionConfirm(false);
  });
  $("compositionStageVerifyConfirmClose")?.addEventListener("click", () => closeCompositionStageVerifyConfirm(false));
  $("compositionStageVerifyConfirmCancel")?.addEventListener("click", () => closeCompositionStageVerifyConfirm(false));
  $("compositionStageVerifyConfirmOk")?.addEventListener("click", () => closeCompositionStageVerifyConfirm(true));
  $("compositionStageVerifyConfirmBackdrop")?.addEventListener("click", (event) => {
    if (event.target.id === "compositionStageVerifyConfirmBackdrop") closeCompositionStageVerifyConfirm(false);
  });

  document.addEventListener("keydown", (event) => {
    if (state.compositionStageVerifyConfirm.open) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeCompositionStageVerifyConfirm(false);
        return;
      }
      trapModalTab(event, "compositionStageVerifyConfirmDialog");
      return;
    }
    if (state.compositionConfirm.open) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeCompositionConfirm(false);
        return;
      }
      trapModalTab(event, "compositionConfirmDialog");
      return;
    }
    if (state.productDetailsConfirm.open) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeProductDetailsConfirm(false);
        return;
      }
      trapModalTab(event, "productDetailsConfirmDialog");
      return;
    }
    if (state.sourceResolve.open) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeSourceResolve();
        return;
      }
      trapModalTab(event, "sourceResolveDialog");
      return;
    }
    if (state.sourceCorrect.open) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeSourceCorrect();
        return;
      }
      trapModalTab(event, "sourceCorrectDialog");
      return;
    }
    if (state.reopen.open) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeReopen();
        return;
      }
      trapModalTab(event, "reopenDialog");
      return;
    }
    if (state.postEntryReconcile.open) {
      if (event.key === "Escape") {
        event.preventDefault();
        closePostEntryReconcile();
        return;
      }
      trapModalTab(event, "postEntryReconcileDialog");
      return;
    }
    if (openQcConfirm.showing === true) return;
    if (state.compositionModalLineId && $("compositionLineModalDialog") && !state.verifyReviewed.open && !$("lineRefBackdrop")) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        void requestCloseCompositionLineModal();
        return;
      }
    }
    if (state.verifyReviewed.open) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeVerifyReviewed();
        return;
      }
      trapModalTab(event, "verifyReviewedDialog");
      return;
    }
    if (event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey) {
      if (isProductMode() || isEditableKeyboardTarget(event.target)) return;
      event.preventDefault();
      if ($("worklistHome") && !$("worklistHome").hidden) $("worklistSearch")?.focus();
      else $("queueSearch")?.focus();
    }
  });

  window.addEventListener("beforeunload", (event) => {
    if (!workspaceIsDirty()) return;
    event.preventDefault();
    event.returnValue = "";
  });
}

async function loadAccessState() {
  access.userId = null;
  access.canView = false;
  access.canEdit = false;
  access.loaded = false;
  access.loadError = false;

  const {
    data: { session },
    error: sessionError,
  } = await supabase.auth.getSession();
  if (sessionError || !session?.user?.id) {
    window.location.href = "/login.html";
    throw sessionError || new Error("No active session");
  }
  access.userId = session.user.id;

  const { data: perms, error } = await supabase.rpc("get_user_permissions", {
    p_user_id: access.userId,
  });
  if (error || !Array.isArray(perms)) {
    access.loadError = true;
    access.loaded = true;
    console.error("[eaushadhi] get_user_permissions failed", error || perms);
    return;
  }
  const hit = perms.find((row) => row?.target === "module:e-aushadhi-automation");
  access.canView = hit?.can_view === true;
  access.canEdit = hit?.can_edit === true;
  access.loaded = true;
}

function programmeHost() {
  return {
    sharedCopy: sharedCopyActions,
    classificationRows: async () => (Array.isArray(state.worklist) ? state.worklist : (await fetchWorklist()).map((row) => normalizeWorklistRow(row))),
    getRoles: () => (state.myRoles ? { ...state.myRoles } : null),
    canEdit: () => canWrite(),
    workerAvailable: () => workerApiAvailable(),
    isProductMode,
    currentSurface: () => state.surface,
    selectedProductId: () => state.selectedProductId,
    getWorklistRow: (productId) => (Array.isArray(state.worklist) ? state.worklist.find((row) => Number(row?.product_id) === Number(productId)) || null : null),
    leaveProduct: () => leaveProduct("backToQueueBtn"),
    setBackLabel: (label) => {
      const btn = $("backToQueueBtn");
      if (btn) btn.textContent = label || "Back to queue";
    },
    showSurface: (mode) => setAppMode(mode),
    openTerminology: () => openReferenceDictionary(),
    openRailList: (surface) => openRailList(surface),
    showPortalWorklist: () => showPortalWorklistSurface(),
    openProduct: async (productId, trigger) => {
      await ensureProductQueue();
      await openProduct(productId, trigger);
    },
    selectTab: (tab) => selectWorkflowTab(tab),
    fetchRecentActivity: (query) => fetchActivity(query),
    refreshAfterWrite: () => {
      void loadReviewHome().catch(() => {});
    },
    getStageReview: () => (Array.isArray(state.stageReview) ? state.stageReview : []),
    getDetailsCards: () => detailsCardStates(),
    getCompositionCards: () => compositionCardStates(),
    getQcCards: () => qcRegisterUi.cardStates(Number(state.selectedProductId)),
    isQcEntryNotNeeded: () => qcEntryNotNeeded(),
    getChanges: () => (productReopened() ? { ...state.portalStatus.reopen.changed, qc_was_approved: state.portalStatus.reopen.approved_before?.qc === true } : null),
    getCopyState: () => {
      queueDocumentStateLoad(); // the Overview shows the copy's standing too, so it needs the same reading as the Documents tab
      if (Number(state.docState?.product_id) !== Number(state.selectedProductId)) return null;
      const copy = describeApprovedCopy(state.docState);
      const shared = state.docState?.shared_copy;
      if (!shared?.heading_copy_waiting || shared.this_product_locked) return copy;
      return { ...copy, label: copy.code === "MISSING" ? "Heading copy not yet added" : "Newer heading copy waiting" };
    },
    getLicensedClassification: () => licensedClassificationText(),
    onWorkspacePainted: () => { if (state.tab === "overview") paintPortalCards(); },
    toast: (message, tone) => showToast(message, tone || "info", 4200),
  };
}

async function initPage() {
  programme = createProgrammeUi(programmeHost());
  setAppMode("programme");
  renderLenses();
  wireEvents();
  try {
    await loadAccessState();
  } catch (err) {
    console.error("[eaushadhi] session failed", err);
    return;
  }
  if (access.loadError) {
    setAccessDenied("Permission check failed. The module is closed until access can be confirmed.");
    return;
  }
  if (access.canView !== true) {
    setAccessDenied("You do not have permission to open e-Aushadhi Review & Control.");
    return;
  }
  applyPermissionUi();
  syncWorkerToolbarUi();
  setStatus("Loading product queue...");
  try {
    const home = loadReviewHome();
    void programme.start();
    await home;
    programme.annotateWorklist();
    setStatus("");
  } catch (err) {
    console.error("[eaushadhi] initial load failed", err);
    toastError(err);
    setStatus(err.message || "Failed to load the product queue.", "error");
  }
}

initPage();
