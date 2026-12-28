/**
 * WP-12 step 1: the entry target (offline). The first controlled product keeps its
 * pinned values; a made-up second product takes every value from server content
 * and is refused when anything is missing or does not match.
 */
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const worker = (name) => join(root, "electron/eaushadhi-worker", name);

const {
  PILOT_ENTRY_TARGET,
  entryTargetFor,
  portalNameFor,
  verifyApprovedCopyBytes,
} = require(worker("entry-target.js"));
const { assertProductLock, rejectKuzhambuSubtype, buildFillPlan } = require(
  worker("product-details-field-map.js"),
);
const { evaluateDuplicateGuard, DUPLICATE_OUTCOME } = require(worker("portal-duplicate-guard.js"));
const { isFirstControlledProduct } = require(worker("product-lock.js"));

let failed = 0;
function assert(condition, label) {
  if (condition) console.log(`OK ${label}`);
  else {
    failed += 1;
    console.error(`FAIL ${label}`);
  }
}

const bytes = Buffer.from("made-up approved copy");
const sha = createHash("sha256").update(bytes).digest("hex");
const made = () => ({
  product: { portal_product_name: "Sample Arishtam" },
  evidence: {
    approved_product_copy_present: true,
    original_file_name: "SAMPLE_ARISHTAM_APPROVED_PRODUCT_COPY.pdf",
    content_sha256: sha,
  },
  classification: { product_subtype: { portal_option_value: "19", label: "Regular" } },
});

// Pilot values do not depend on server content.
const pilot = entryTargetFor(262, { product: { portal_product_name: "Something else" } });
assert(pilot.ok && pilot.target === PILOT_ENTRY_TARGET, "first product keeps its pinned target");
assert(PILOT_ENTRY_TARGET.portalName === "Karpooradi Thailam", "pinned name unchanged");
assert(PILOT_ENTRY_TARGET.subtype.value === "31", "pinned sub type unchanged");

const second = entryTargetFor(9001, made());
assert(second.ok, "made-up product gets a target from server content");
assert(second.target?.portalName === "Sample Arishtam", "name comes from content");
assert(second.target?.subtype.value === "19", "sub type comes from content");
assert(isFirstControlledProduct(9001) === false, "a target does not by itself allow entry");

for (const [label, code, mutate] of [
  ["no portal name", "ENTRY_TARGET_NAME_MISSING", (c) => delete c.product.portal_product_name],
  ["no approved copy", "ENTRY_TARGET_COPY_MISSING", (c) => (c.evidence.approved_product_copy_present = false)],
  ["no fingerprint", "ENTRY_TARGET_COPY_FINGERPRINT_MISSING", (c) => (c.evidence.content_sha256 = null)],
  ["no sub type", "ENTRY_TARGET_SUBTYPE_MISSING", (c) => (c.classification.product_subtype = null)],
]) {
  const content = made();
  mutate(content);
  assert(entryTargetFor(9001, content).code === code, `refused: ${label}`);
}
assert(entryTargetFor(0, made()).ok === false, "refused: no product id");
assert(portalNameFor(9001, {}) === "", "no target gives an empty name, never the pilot's");

const target = second.target;
assert(assertProductLock(9001, made(), target).ok, "name check passes for its own target");
assert(assertProductLock(9001, made()).ok === false, "other product is refused without its target");
assert(rejectKuzhambuSubtype(made(), target).ok, "own sub type accepted");
assert(rejectKuzhambuSubtype(made()).ok === false, "other sub type refused for the first product");
assert(
  rejectKuzhambuSubtype({ classification: { product_subtype: { portal_option_value: "19", label: "Kuzhambu" } } }, target)
    .code === "INTERNAL_SUBTYPE_REJECTED",
  "internal sub type is never sent",
);
const plan = buildFillPlan(made(), { target });
assert(plan.expectedPortalProductName === "Sample Arishtam", "fill plan names the target product");
assert(
  plan.expectedApprovedCopyName === "SAMPLE_ARISHTAM_APPROVED_PRODUCT_COPY.pdf",
  "fill plan names the target's approved copy",
);

const search = (targetName, rows = []) => ({
  source: "LoadProductDataforLegacy",
  mechanism: "datatable_list_post",
  transportSearch: "",
  transportSearchBlank: true,
  localExactEvaluation: true,
  targetName,
  totalCount: rows.length,
  rows,
  coverageComplete: true,
});
assert(
  evaluateDuplicateGuard(search("Sample Arishtam"), "Sample Arishtam").outcome === DUPLICATE_OUTCOME.NONE,
  "duplicate check works for another name",
);
assert(
  evaluateDuplicateGuard(search("Karpooradi Thailam"), "Sample Arishtam").outcome ===
    DUPLICATE_OUTCOME.SEARCH_INCOMPLETE,
  "a search made for a different name is not accepted",
);
assert(
  evaluateDuplicateGuard(search(""), "").outcome === DUPLICATE_OUTCOME.SEARCH_INCOMPLETE,
  "an empty name never passes the duplicate check",
);

assert(verifyApprovedCopyBytes(bytes, { sha256: sha, sizeBytes: bytes.length, requireFingerprint: true }).ok, "matching file accepted");
assert(
  verifyApprovedCopyBytes(Buffer.from("another file"), { sha256: sha, requireFingerprint: true }).code ===
    "APPROVED_COPY_CONTENT_MISMATCH",
  "changed file refused",
);
assert(
  verifyApprovedCopyBytes(bytes, { sha256: sha, sizeBytes: bytes.length + 1 }).code === "APPROVED_COPY_CONTENT_MISMATCH",
  "wrong size refused",
);
assert(
  verifyApprovedCopyBytes(bytes, { requireFingerprint: true }).code === "APPROVED_COPY_FINGERPRINT_MISSING",
  "missing fingerprint refused",
);

// The duplicate guard still has a default name, so every production call must pass one.
for (const file of ["product-details-executor.js", "product-details-trusted.js"]) {
  const src = readFileSync(worker(file), "utf8");
  const bare = src.match(/evaluateDuplicateGuard\(\s*[\w.]+\s*\)/g) || [];
  assert(bare.length === 0, `${file}: every duplicate check names its product`);
}

if (failed) {
  console.error(`\n${failed} assertion(s) failed`);
  process.exit(1);
}
console.log("\nEntry target smokes passed (offline).");
