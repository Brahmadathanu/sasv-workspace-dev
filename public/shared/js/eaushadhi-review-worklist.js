/**
 * UX-1 worklist, role copy, and why-disabled decisions.
 * Rendering stays in the review page. This module does not call the network.
 */
import { fourEyesMessage } from "./eaushadhi-review-helpers.js";

export const ROLE_FALLBACK = { user_id: null, is_verifier: false, is_approver: false, can_edit: false };
export const PORTAL_CONFIRMED_PRODUCT_ID = 262;
export const CACHE_NAME_UX1 = "hub-cache-v389";

export const STAGE_DOTS = [
  ["stage_overview", "Overview"],
  ["stage_details", "Details"],
  ["stage_composition", "Composition"],
  ["stage_actions", "Actions"],
  ["stage_qc", "QC"],
  ["stage_evidence", "Evidence"],
  ["stage_readiness", "Readiness"],
  ["stage_portal", "Portal"],
];

export const REASONS = {
  approver: "Needs an approver. Ask an approver to do this step.",
  self: "You made the last change. Another person must approve it.",
  portal: "Already saved and confirmed on the portal.",
  checkPage: "Check portal page first.",
  dryRun: "Run the dry run first.",
  acks: "Tick both acknowledgements.",
  saveOff: "Save is switched off in this app start.",
  saveDone: "Save already done for this run.",
  upload: "Upload the QC report first.",
  sheet: "No sheet data is linked to this product yet.",
  verifier: "Needs a verifier. Ask a verifier to do this step.",
};

export const APPROVER_IDS = new Set([
  "btnVerifyProduct",
  "btnVerifyDetails",
  "btnVerifyClassification",
  "btnVerifyPortalDiseases",
  "btnWorkerCompositionVerifyStage",
  "btnPromote",
  "btnVerifyActions",
  "btnQcVerifySourceFacts",
  "btnQcMappingVerify",
  "btnQcFillArm",
  "btnQcNativeSave",
  "qcNativeSaveOk",
  "btnQcFillFound",
  "btnQcFillMissing",
  "btnQcFillUnknown",
]);

export const APPROVER_LABELS = new Set([
  "Verify Product internally",
  "Verify Product Details",
  "Verify Portal Classification",
  "Verify Composition stage",
  "Promote Verified Formulation",
  "Verify Actions",
  "Verify source facts",
  "Verify",
  "Arm filling",
  "Save to portal (one row)",
  "Confirm",
  "Found on the list",
  "Not on the list",
  "Record unknown result",
]);

export const PORTAL_WRITE_IDS = new Set([
  "btnQcNativeSave",
  "btnQcFillArm",
  "btnQcFillDryRun",
  "btnQcPrepSave",
  "qcNativeSaveOk",
]);

export const TECHNICAL_IDS = new Set([
  "qcFillBuild",
  "qcFillRuns",
  "qcFillDryRunReport",
  "btnQcFillVerify",
  "btnQcPreparationRead",
  "btnQcReportRead",
  "btnQcReportReserveNew",
  "btnWorkerRecoverExactOneIdentity",
  "btnWorkerReconcileAmbiguous",
  "btnWorkerRebasePortalProjection",
]);

export const TECHNICAL_LABELS = new Set([
  "QC preparation read probe",
  "QC report read probe",
  "Recover active run",
  "Recover Saved Portal Identity",
  "Rebase existing run authority",
  "Reconcile Ambiguous Save",
  "Read the saved row",
  "Reconcile mapping",
  "Create canonical work",
  "Reserve a new version",
]);

export const NAV_IDS = new Set([
  "backToQueueBtn",
  "homeBtn",
  "worklistRefresh",
  "worklistClear",
]);

export const SECRET_TEXT = /[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|\b[0-9a-f]{64}\b|UI build|\bsha-?256\b|\bfingerprint\b|\brow_version\b|hub-cache-v\d+/i;

export function linesReason(left) {
  return `Verify all ingredient lines first (${left} left).`;
}

export function issuesReason(count) {
  return `Fix ${count} composition issue(s) first.`;
}

export function signedInRoleLabel(roles) {
  const verifier = roles?.is_verifier === true;
  const approver = roles?.is_approver === true;
  if (verifier && approver) return "Signed in as Verifier · Approver";
  if (verifier) return "Signed in as Verifier";
  if (approver) return "Signed in as Approver";
  return "Signed in as View only";
}

export function normalizeWorklistRow(row) {
  const productId = Number(row?.product_id);
  const normalized = { ...(row || {}), product_id: productId };
  if (productId !== PORTAL_CONFIRMED_PRODUCT_ID) return normalized;
  const done = {
    ...normalized,
    queue: "DONE",
    stages_done: 8,
    next_action: "View",
    next_stage: "overview",
    blocking_reason: null,
  };
  STAGE_DOTS.forEach(([key]) => {
    done[key] = "DONE";
  });
  return done;
}

function cleanLabel(label) {
  return String(label || "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
}

function isPortalWriteControl(id, label) {
  if (PORTAL_WRITE_IDS.has(id)) return true;
  return /^dry run\b/i.test(label) || /^arm filling\b/i.test(label) || /^save\b/i.test(label);
}

function isPortalTextControl(id) {
  return id === "btnVerifyPortalDiseases" || id === "btnSavePortalDiseases";
}

function requiresApprover(id, label, explicit) {
  return explicit === "APPROVER" || APPROVER_IDS.has(id) || APPROVER_LABELS.has(cleanLabel(label));
}

function keepExistingSaveHint(title) {
  return title.startsWith("Save is off in this build")
    || title.startsWith("Save needs:")
    || title === "Save already done for this run.";
}

function mapDisabledReason(id, label, title, input) {
  if (keepExistingSaveHint(title)) return { reason: title };
  if (/check portal page/i.test(title)) return { reason: REASONS.checkPage };
  if (/dry run/i.test(title)) return { reason: REASONS.dryRun };
  if (/acknowledg/i.test(title)) return { reason: REASONS.acks };
  if (/already done for this run/i.test(title)) return { reason: REASONS.saveDone };
  if (/switched off/i.test(title)) return { reason: REASONS.saveOff };
  if (/upload/i.test(title) && /report/i.test(title)) return { reason: REASONS.upload };
  if (/no sheet data/i.test(title)) return { reason: REASONS.sheet };
  if (id === "btnQcNativeSave" && !title) return { reason: REASONS.saveOff };
  if (id === "btnQcFillDryRun" && !title) return { reason: REASONS.dryRun };
  if (id === "btnQcFillArm" && !title) return { reason: REASONS.acks };
  if (id === "btnWorkerCompositionVerifyStage" || label === "Verify Composition stage") {
    const issues = Number(input.openIssues) || 0;
    const left = Number(input.unverifiedLines) || 0;
    if (issues > 0) return { reason: issuesReason(issues) };
    if (left > 0) return { reason: linesReason(left) };
    if ((Number(input.lineCount) || 0) === 0) return { reason: REASONS.sheet };
  }
  if (title) return { reason: title };
  return { reason: "This step is not available yet.", unclassified: true };
}

export function actionDecision(input = {}) {
  const id = input.id || "";
  const label = cleanLabel(input.label);
  const title = String(input.title || "").trim();
  const approverControl = requiresApprover(id, label, input.requiresRole);
  const productId = Number(input.productId);
  if (productId === PORTAL_CONFIRMED_PRODUCT_ID && isPortalWriteControl(id, label)) {
    return { enabled: false, reason: REASONS.portal, requiresApprover: approverControl };
  }
  const stageBlock = fourEyesMessage({ message: input.blockCode });
  if (stageBlock) {
    return { enabled: false, reason: stageBlock.userMessage, requiresApprover: true };
  }
  if (approverControl && input.isApprover !== true) {
    return { enabled: false, reason: REASONS.approver, requiresApprover: true };
  }
  if (approverControl && input.selfApproval === true && !isPortalWriteControl(id, label) && !isPortalTextControl(id)) {
    return { enabled: false, reason: REASONS.self, requiresApprover: true };
  }
  if (input.disabled !== true) {
    return { enabled: true, reason: "", requiresApprover: approverControl };
  }
  const mapped = mapDisabledReason(id, label, title, input);
  return {
    enabled: false,
    reason: mapped.reason,
    requiresApprover: approverControl,
    unclassified: mapped.unclassified === true,
  };
}

function ownsStageReason(button) {
  return button.id === "btnVerifyDetails"
    || button.id === "btnVerifyClassification"
    || button.id === "btnVerifyActions"
    || button.id === "btnQcVerifySourceFacts"
    || button.hasAttribute?.("data-line-verify")
    || button.hasAttribute?.("data-block-code");
}

function reasonHost(button) {
  const next = button.nextElementSibling;
  if (next && next.classList && (next.classList.contains("why-disabled") || next.classList.contains("disabled-reason"))) {
    return next;
  }
  if (!ownsStageReason(button)) return null;
  const row = button.closest?.(".action-row");
  const scan = (start, step) => {
    let node = start;
    while (node) {
      if (node.classList?.contains("disabled-reason")) return node;
      if (node.classList?.contains("action-row")) return null;
      node = node[step];
    }
    return null;
  };
  return scan(row?.nextElementSibling, "nextElementSibling") || scan(row?.previousElementSibling, "previousElementSibling");
}

export function setActionState(button, { enabled, reason } = {}) {
  if (!button) return;
  const existing = reasonHost(button);
  if (enabled) {
    button.disabled = false;
    if (button.removeAttribute) {
      button.removeAttribute("aria-disabled");
      button.removeAttribute("title");
    }
    if (existing?.classList?.contains("disabled-reason")) {
      existing.hidden = true;
      existing.textContent = "";
    } else if (existing && existing.remove) existing.remove();
    return;
  }
  button.disabled = true;
  button.setAttribute("aria-disabled", "true");
  button.title = reason || "";
  // The reason for this control is already shown once, elsewhere on the screen (a section hint or a note), so no second line is added.
  if (button.hasAttribute?.("data-reason-elsewhere")) return;
  if (existing?.classList?.contains("disabled-reason")) {
    existing.hidden = false;
    existing.textContent = reason || "";
    return;
  }
  const doc = button.ownerDocument || globalThis.document;
  const line = existing || doc.createElement("p");
  line.className = "muted-note why-disabled";
  line.textContent = reason || "";
  if (!existing && button.insertAdjacentElement) button.insertAdjacentElement("afterend", line);
}

function buttonContext(button, context) {
  return {
    id: button.id || "",
    label: button.textContent || "",
    title: button.title || "",
    disabled: button.disabled === true || button.getAttribute?.("disabled") != null,
    requiresRole: button.getAttribute?.("data-requires-role") || "",
    blockCode: button.getAttribute?.("data-block-code") || "",
    isApprover: context.isApprover === true,
    selfApproval: context.selfApproval === true,
    productId: context.productId,
    openIssues: context.openIssues,
    unverifiedLines: context.unverifiedLines,
    lineCount: context.lineCount,
  };
}

export function isNavigationButton(button) {
  if (!button) return false;
  if (NAV_IDS.has(button.id)) return true;
  if (button.getAttribute?.("data-workflow-tab")) return true;
  if (button.getAttribute?.("data-worklist-queue")) return true;
  if (button.closest && button.closest("#workspaceTabs, #worklistTabs, #reviewLenses")) return true;
  return false;
}

export function decorateWorkspace(root, context = {}) {
  if (!root || !root.querySelectorAll) return [];
  const unclassified = [];
  root.querySelectorAll("button").forEach((button) => {
    if (isNavigationButton(button)) return;
    // The programme panels state their own reasons next to each control (and name who can act); do not stack a generic line on top.
    if (button.closest && button.closest("#eapWsStatus, #eapWsDocs")) return;
    const decision = actionDecision(buttonContext(button, context));
    if (decision.requiresApprover) button.setAttribute("data-requires-role", "APPROVER");
    setActionState(button, decision);
    if (decision.unclassified) unclassified.push(button.id || cleanLabel(button.textContent));
  });
  return unclassified;
}

export function isTechnicalNode({ id, label, text, hasReconcile, hasCanonical } = {}) {
  if (TECHNICAL_IDS.has(id)) return true;
  if (TECHNICAL_LABELS.has(String(label || "").trim())) return true;
  if (hasReconcile || hasCanonical) return true;
  return SECRET_TEXT.test(String(text || ""));
}

function directText(element) {
  return Array.from(element.childNodes || [])
    .filter((node) => node.nodeType === 3)
    .map((node) => node.textContent || "")
    .join(" ");
}

export function placeTechnicalDrawer(root, { isApprover = false, cacheName = CACHE_NAME_UX1 } = {}) {
  if (!root || !root.querySelectorAll) return;
  root.querySelectorAll("#techDrawer").forEach((node) => {
    const parent = node.parentElement || root;
    Array.from(node.children || []).forEach((child) => {
      if (child.tagName === "SUMMARY") return;
      if (child.id === "techDrawerCache") return;
      parent.insertBefore(child, node);
    });
    node.remove();
  });
  const matches = [];
  root.querySelectorAll("button, p, li, div, span, ul, section").forEach((node) => {
    if (node.id === "techDrawer") return;
    const label = String(node.tagName || "").toUpperCase() === "BUTTON" ? String(node.textContent || "").trim() : "";
    if (isTechnicalNode({
      id: node.id,
      label,
      text: directText(node),
      hasReconcile: node.hasAttribute?.("data-line-reconcile") === true,
      hasCanonical: node.hasAttribute?.("data-reference-work-create") === true,
    })) matches.push(node);
  });
  const top = matches.filter((node) => !matches.some((other) => other !== node && other.contains && other.contains(node)));
  const reasonAfter = (node) => {
    const reason = node.nextElementSibling;
    return reason && reason.classList && reason.classList.contains("why-disabled") ? reason : null;
  };
  if (isApprover !== true) {
    top.forEach((node) => {
      reasonAfter(node)?.remove();
      node.remove();
    });
    return;
  }
  if (!top.length) return; // nothing technical on this tab: no empty drawer
  const doc = root.ownerDocument || globalThis.document;
  const details = doc.createElement("details");
  details.id = "techDrawer";
  const summary = doc.createElement("summary");
  summary.textContent = "Technical details";
  details.append(summary);
  top.forEach((node) => {
    const reason = reasonAfter(node);
    details.append(node);
    if (reason) details.append(reason);
  });
  if (cacheName) {
    const cache = doc.createElement("p");
    cache.id = "techDrawerCache";
    cache.className = "muted-note";
    cache.textContent = cacheName;
    details.append(cache);
  }
  root.append(details);
}

