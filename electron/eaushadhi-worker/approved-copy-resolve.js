/* eslint-env node */

/**
 * Trusted main-process resolver for Karpooradi approved product copy upload file.
 * Metadata presence alone is never enough — must obtain a worker-local file path.
 */

const fs = require("fs");
const path = require("path");
const { randomUUID } = require("crypto");
const { FIRST_CONTROLLED_PRODUCT_ID } = require("./product-lock");
const { EXPECTED_APPROVED_COPY_NAME } = require("./product-details-field-map");
const { namesEqualExact } = require("./lookup-equality");
const { verifyApprovedCopyBytes } = require("./entry-target");
const serverClient = require("./server-client");
const { isPathInsideRoot } = require("./capture/persist");

const APPROVED_COPY_CACHE_DIR = "eaushadhi-approved-copy-cache";
const DEFAULT_SIGNED_URL_SECONDS = 120;

function approvedCopyCacheRoot(userDataPath) {
  return path.resolve(String(userDataPath || ""), APPROVED_COPY_CACHE_DIR);
}

function pickCopyRecord(raw) {
  if (!raw) return null;
  if (Array.isArray(raw)) return raw[0] || null;
  if (typeof raw === "object") {
    if (raw.storage_path || raw.original_file_name) return raw;
    if (raw.copy && typeof raw.copy === "object") return raw.copy;
    if (raw.document && typeof raw.document === "object") return raw.document;
  }
  return null;
}

function filenameMatchesGoverned(name, expected = EXPECTED_APPROVED_COPY_NAME) {
  // Exact filename only (NFC/trim/case-insensitive via namesEqualExact).
  // No regex / substring / version-variant acceptance.
  return Boolean(expected) && namesEqualExact(String(name || ""), expected);
}

/**
 * Resolve a Playwright-uploadable local path for product 262 approved PDF.
 *
 * @param {object} args
 * @param {number} args.productId
 * @param {string} args.accessToken
 * @param {string} args.userDataPath
 * @param {Function} args.callRpc
 * @param {object} [args.evidence] content_get evidence (non-authoritative alone)
 * @param {string} [args.expectedFileName]
 */
async function resolveApprovedProductCopyFile(args = {}) {
  const productId = Number(args.productId);
  if (!Number.isInteger(productId) || productId <= 0) {
    return {
      ok: false,
      code: "PRODUCT_LOCK_REJECTED",
      message: "A product is required.",
    };
  }
  // The first product keeps its pinned file name; any other uses the trusted target's name and must carry a fingerprint.
  const pinned = productId === FIRST_CONTROLLED_PRODUCT_ID;
  if (typeof args.callRpc !== "function") {
    return {
      ok: false,
      code: "RESOLVER_RPC_MISSING",
      message: "Trusted RPC adapter is required for approved-copy resolution.",
    };
  }
  if (!args.accessToken) {
    return {
      ok: false,
      code: "RESOLVER_TOKEN_MISSING",
      message: "Access token is required for approved-copy download.",
    };
  }
  if (!args.userDataPath) {
    return {
      ok: false,
      code: "RESOLVER_USERDATA_MISSING",
      message: "Worker userData path is required for temp approved-copy storage.",
    };
  }

  // Renderer-supplied filesystem paths are never accepted.
  if (args.rendererLocalPath || args.localPathFromRenderer) {
    return {
      ok: false,
      code: "RENDERER_PATH_REJECTED",
      message: "Renderer filesystem paths cannot satisfy approved-copy resolution.",
    };
  }

  const evidencePresent = args.evidence?.approved_product_copy_present === true;
  if (!evidencePresent) {
    return {
      ok: false,
      code: "APPROVED_COPY_METADATA_MISSING",
      message: "content_get does not report approved product copy present.",
    };
  }

  let rpcRow;
  try {
    rpcRow = await args.callRpc("rpc_eaushadhi_approved_product_copy_get", {
      p_product_id: productId,
    });
  } catch (error) {
    return {
      ok: false,
      code: "APPROVED_COPY_GET_FAILED",
      message: error?.message || "rpc_eaushadhi_approved_product_copy_get failed.",
    };
  }

  const copy = pickCopyRecord(rpcRow);
  if (!copy) {
    return {
      ok: false,
      code: "APPROVED_COPY_RECORD_MISSING",
      message: "Approved copy RPC returned no document record.",
    };
  }

  const fileName = String(copy.original_file_name || "").trim();
  const evidenceName = String(args.evidence?.original_file_name || "").trim();
  const expected = pinned ? EXPECTED_APPROVED_COPY_NAME : String(args.expectedFileName || "").trim();
  const matches = (name) => filenameMatchesGoverned(name, expected);
  // Both evidence and RPC record must resolve to the exact governed V01 filename.
  if (
    !matches(fileName) ||
    (evidenceName && !matches(evidenceName)) ||
    (args.expectedFileName && !matches(args.expectedFileName)) ||
    !matches(expected)
  ) {
    return {
      ok: false,
      code: "APPROVED_COPY_NAME_MISMATCH",
      message: `Expected governed filename ${expected || "(none)"}.`,
      fileName: fileName || evidenceName || null,
    };
  }

  const storageBucket = String(
    copy.storage_bucket || args.evidence?.storage_bucket || "eaushadhi-evidence",
  ).trim();
  const storagePath = String(
    copy.storage_path || args.evidence?.storage_path || "",
  ).trim();
  if (!storageBucket || !storagePath) {
    return {
      ok: false,
      code: "APPROVED_COPY_STORAGE_MISSING",
      message: "Approved copy storage_bucket/storage_path missing.",
    };
  }

  const cacheRoot = approvedCopyCacheRoot(args.userDataPath);
  try {
    fs.mkdirSync(cacheRoot, { recursive: true });
  } catch {
    return {
      ok: false,
      code: "APPROVED_COPY_CACHE_FAILED",
      message: "Approved product copy cache could not be prepared.",
    };
  }
  // Preserve exact governed basename for Playwright File.name proof.
  // Uniqueness is via parent directory only — never prefix the filename.
  const safeName = path.basename(fileName).replace(/[^\w.\-]+/g, "_");
  if (!matches(safeName)) {
    return {
      ok: false,
      code: "APPROVED_COPY_NAME_MISMATCH",
      message: `Expected governed filename ${expected || "(none)"}.`,
      fileName: safeName || fileName || null,
    };
  }
  const uniqueDir = path.join(cacheRoot, randomUUID());
  const localPath = path.join(uniqueDir, safeName);
  if (!isPathInsideRoot(uniqueDir, cacheRoot) || !isPathInsideRoot(localPath, cacheRoot)) {
    return {
      ok: false,
      code: "APPROVED_COPY_PATH_ESCAPE",
      message: "Resolved temp path escaped the worker cache root.",
    };
  }
  try {
    fs.mkdirSync(uniqueDir, { recursive: true });
  } catch {
    return {
      ok: false,
      code: "APPROVED_COPY_CACHE_FAILED",
      message: "Approved product copy cache could not be prepared.",
    };
  }

  const removeTempArtifacts = () => {
    try {
      if (fs.existsSync(localPath)) fs.unlinkSync(localPath);
    } catch {
      // best-effort
    }
    try {
      if (fs.existsSync(uniqueDir)) {
        fs.rmSync(uniqueDir, { recursive: true, force: true });
      }
    } catch {
      // best-effort
    }
  };

  let signedUrl = null;
  try {
    const client = serverClient.createUserScopedClient(args.accessToken);
    try {
      const { data, error } = await client.storage
        .from(storageBucket)
        .createSignedUrl(storagePath, DEFAULT_SIGNED_URL_SECONDS);
      if (error) throw error;
      signedUrl = data?.signedUrl || null;
    } finally {
      try {
        await client.removeAllChannels();
      } catch {
        // ignore
      }
    }
  } catch (error) {
    removeTempArtifacts();
    return {
      ok: false,
      code: "APPROVED_COPY_SIGNED_URL_FAILED",
      message: error?.message || "createSignedUrl failed.",
    };
  }

  if (!signedUrl) {
    removeTempArtifacts();
    return {
      ok: false,
      code: "APPROVED_COPY_SIGNED_URL_MISSING",
      message: "Signed URL was empty.",
    };
  }

  try {
    const response = await fetch(signedUrl);
    if (!response.ok) {
      removeTempArtifacts();
      return {
        ok: false,
        code: "APPROVED_COPY_DOWNLOAD_FAILED",
        message: `Approved copy download HTTP ${response.status}.`,
      };
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    if (!buffer.length) {
      removeTempArtifacts();
      return {
        ok: false,
        code: "APPROVED_COPY_EMPTY",
        message: "Approved copy download was empty.",
      };
    }
    const proof = verifyApprovedCopyBytes(buffer, {
      sha256: args.evidence?.content_sha256,
      sizeBytes: copy.file_size_bytes,
      requireFingerprint: !pinned,
    });
    if (!proof.ok) {
      removeTempArtifacts();
      return proof;
    }
    fs.writeFileSync(localPath, buffer);
  } catch (error) {
    removeTempArtifacts();
    return {
      ok: false,
      code: "APPROVED_COPY_DOWNLOAD_FAILED",
      message: error?.message || "Approved copy download failed.",
    };
  }

  const cleanup = () => {
    removeTempArtifacts();
  };

  return {
    ok: true,
    code: "APPROVED_COPY_RESOLVED",
    productId,
    fileName: safeName,
    storageBucket,
    storagePath,
    localPath,
    cleanup,
    // Never return signed URL to renderer callers.
  };
}

module.exports = {
  APPROVED_COPY_CACHE_DIR,
  EXPECTED_APPROVED_COPY_NAME,
  approvedCopyCacheRoot,
  filenameMatchesGoverned,
  resolveApprovedProductCopyFile,
  pickCopyRecord,
};
