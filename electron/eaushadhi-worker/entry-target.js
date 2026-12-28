/* eslint-env node */

/**
 * The values that identify what is being entered for one product (WP-12).
 *
 * Built only in the main process, from the product id and server content.
 * The first controlled product keeps its deliberately pinned values; any other
 * product takes every value from approved server data, and anything missing
 * means no target at all.
 *
 * This module does not decide which products may be entered: product-lock.js does.
 */

const { createHash } = require("crypto");
const { FIRST_CONTROLLED_PRODUCT_ID } = require("./product-lock");
const { normalizeLookupName } = require("./lookup-equality");

const PILOT_ENTRY_TARGET = Object.freeze({
  productId: FIRST_CONTROLLED_PRODUCT_ID,
  pinned: true,
  portalName: "Karpooradi Thailam",
  // Deliberate pilot safeguard (kept, not obsolete): Product 262 automation attaches exactly this governed file.
  // The canonical server naming (EA-CANON Stage 1, P%04d + product slug + V%02d) produces the identical string for
  // Product 262's existing approved copy, and the Stage 1 backfill registers that copy under it.
  // A later approved-copy version (V02 ...) is intentionally NOT accepted until the pilot lock is re-approved.
  approvedCopyName: "EAUSHADHI_P0262_KARPOORADI_THAILAM_APPROVED_PRODUCT_COPY_V01.pdf",
  subtype: Object.freeze({ value: "31", label: "-" }),
});

const SHA256_PATTERN = /^[0-9a-f]{64}$/i;

function refused(code, message) {
  return { ok: false, code, message };
}

/**
 * @param {number} productId
 * @param {object} [content] server content payload (rpc_eaushadhi_worker_content_get)
 * @returns {{ok:true,target:object}|{ok:false,code:string,message:string}}
 */
function entryTargetFor(productId, content) {
  const id = Number(productId);
  if (!Number.isInteger(id) || id <= 0) {
    return refused("ENTRY_TARGET_PRODUCT_INVALID", "A positive product id is required.");
  }
  if (id === PILOT_ENTRY_TARGET.productId) {
    return { ok: true, target: PILOT_ENTRY_TARGET };
  }

  const portalName = normalizeLookupName(content?.product?.portal_product_name);
  if (!portalName) {
    return refused("ENTRY_TARGET_NAME_MISSING", "The product has no approved portal product name.");
  }
  const approvedCopyName = String(content?.evidence?.original_file_name || "").trim();
  if (content?.evidence?.approved_product_copy_present !== true || !approvedCopyName) {
    return refused("ENTRY_TARGET_COPY_MISSING", "The product has no current approved copy.");
  }
  if (!SHA256_PATTERN.test(String(content?.evidence?.content_sha256 || ""))) {
    return refused(
      "ENTRY_TARGET_COPY_FINGERPRINT_MISSING",
      "The approved copy has no content fingerprint.",
    );
  }
  const subtype = content?.classification?.product_subtype || {};
  const value = String(subtype.portal_option_value || "").trim();
  const label = String(subtype.label || "").trim();
  if (!value || !label) {
    return refused(
      "ENTRY_TARGET_SUBTYPE_MISSING",
      "The product has no approved portal sub type.",
    );
  }

  return {
    ok: true,
    target: Object.freeze({
      productId: id,
      pinned: false,
      portalName,
      approvedCopyName,
      subtype: Object.freeze({ value, label }),
    }),
  };
}

/** Target, or an exception. For places that only run after the preflight gates. */
function requireEntryTarget(productId, content) {
  const resolved = entryTargetFor(productId, content);
  if (resolved.ok) return resolved.target;
  const error = new Error(resolved.message);
  error.code = resolved.code;
  throw error;
}

/** Portal name, or "" when there is no target. "" never matches anything. */
function portalNameFor(productId, content) {
  const resolved = entryTargetFor(productId, content);
  return resolved.ok ? resolved.target.portalName : "";
}

/**
 * Check downloaded approved-copy bytes against what the server recorded.
 * requireFingerprint is true for every product that has no pinned file name.
 */
function verifyApprovedCopyBytes(buffer, { sha256, sizeBytes, requireFingerprint } = {}) {
  const expected = String(sha256 || "").trim();
  if (!expected) {
    if (requireFingerprint) {
      return refused(
        "APPROVED_COPY_FINGERPRINT_MISSING",
        "The approved copy has no content fingerprint.",
      );
    }
  } else if (createHash("sha256").update(buffer).digest("hex") !== expected.toLowerCase()) {
    return refused(
      "APPROVED_COPY_CONTENT_MISMATCH",
      "The downloaded approved copy is not the file that was recorded.",
    );
  }
  if (sizeBytes != null && sizeBytes !== "" && Number(sizeBytes) !== buffer.length) {
    return refused(
      "APPROVED_COPY_CONTENT_MISMATCH",
      "The downloaded approved copy does not have the recorded size.",
    );
  }
  return { ok: true };
}

module.exports = {
  PILOT_ENTRY_TARGET,
  entryTargetFor,
  requireEntryTarget,
  portalNameFor,
  verifyApprovedCopyBytes,
};
