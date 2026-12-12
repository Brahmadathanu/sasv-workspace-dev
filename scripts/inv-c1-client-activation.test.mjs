// C1 production activation: canonical consumption readers are the default in the PWA; legacy is a client rollback; writers stay unaffected.
import assert from "node:assert/strict";
import fs from "node:fs";
import { inventoryPreviewPath } from "../public/shared/js/inventory-preview-session.js";

const read = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const origin = "https://app.test";
let n = 0; const ok = (name, fn) => { fn(); console.log("PASS:", name); n++; };
const exp = "/shared/stock-purchase-explorer.html", board = "/shared/mrp-material-board.html", pec = "/shared/procurement-execution-console.html";

ok("Explorer and MRP board take the canonical session path by default; legacy and unknown modes do not", () => {
  for (const p of [exp, board, exp.replace(".html", ""), board + "?horizon_start=2026-12-01"]) assert.ok(inventoryPreviewPath(p, origin), p);
  for (const p of [exp, board]) {
    assert.equal(inventoryPreviewPath(p + "?inventoryPreview=legacy", origin), null);
    assert.equal(inventoryPreviewPath(p + "?inventoryPreview=other", origin), null);
    assert.equal(inventoryPreviewPath(p + "?inventoryPreview=", origin), null);
    assert.ok(inventoryPreviewPath(p + "?inventoryPreview=canonical", origin));
  }
});
ok("the procurement console keeps its own session handling unless the explicit read-only preview is requested", () => {
  assert.equal(inventoryPreviewPath(pec, origin), null);
  assert.equal(inventoryPreviewPath(pec + "?inventoryPreview=legacy", origin), null);
  assert.ok(inventoryPreviewPath(pec + "?inventoryPreview=canonical", origin));
});
ok("no other page or origin can become a sign-in destination", () => {
  for (const p of ["/shared/other.html", "//evil.test/shared/stock-purchase-explorer.html", "https://evil.test/shared/mrp-material-board.html", "shared/mrp-material-board.html"]) assert.equal(inventoryPreviewPath(p, origin), null, p);
});
ok("shared flags: canonical is the default, legacy is the rollback, explicit preview stays distinct", () => {
  const s = read("public/shared/js/canonical-inventory-preview.js");
  assert.match(s, /export const canonicalInventoryPreview = inventoryMode === "canonical"/);
  assert.match(s, /export const canonicalConsumption = inventoryMode !== "legacy"/);
});
ok("Explorer reads canonical data by default and no longer depends on the explicit preview flag", () => {
  const s = read("public/shared/js/stock-purchase-explorer.js");
  assert.ok(!s.includes("canonicalInventoryPreview"));
  for (const rpc of ["inv_explorer_overview_alias", "inv_explorer_consumption_alias"]) assert.ok(s.includes(rpc));
  for (const rpc of ["inv_explorer_overview_canonical_preview", "fn_consumption_summary_filtered", "canonicalConsumption"]) assert.ok(!s.includes(rpc), `${rpc} is retired from the Explorer (no legacy rollback path)`);
  assert.match(s, /independent verification not available/); // provenance stays in the stock tooltip (repeated labels were removed in 8e715a80)
});
ok("MRP board: canonical rates by default; the allocation deep-link stays available outside the read-only preview", () => {
  const s = read("public/shared/js/mrp-material-board.js");
  assert.match(s, /if \(canonicalConsumption\) \{\n\s+const rates/);
  assert.match(s, /\} else if \(canonicalInventoryPreview\) \{\n\s+openBtn\.hidden = true/);
});
ok("procurement console: canonical review readers by default, writers only disabled in the explicit read-only preview", () => {
  const s = read("public/shared/js/procurement-execution-console.js");
  assert.match(s, /return !canonicalInventoryPreview && Boolean\(accessState\.canEdit\)/);
  assert.match(s, /canonicalConsumption \? "proc_pec_ccf_pr_canonical_preview" : "proc_pec_ccf_pr_preview"/);
  assert.match(s, /canonicalInventoryPreview \? await inventoryPreviewReady\(\) : await requireSession\(\)/);
  assert.ok(s.includes('"proc_pec_s4_pr_evidence"'), "frozen historical evidence reader untouched");
});
ok("cache busting: page scripts and the shared module version were advanced", () => {
  assert.match(read("public/shared/stock-purchase-explorer.html"), /stock-purchase-explorer\.js\?v=\d{8}-[a-z0-9]+/); // the Explorer asset version advances with each client change
  assert.match(read("public/shared/mrp-material-board.html"), /mrp-material-board\.js\?v=20261208-c1/);
  assert.match(read("public/shared/js/supabaseClient.js"), /inventory-preview-session\.js\?v=20261208-c1/);
  assert.match(read("public/sw.js"), /hub-cache-v396/);
});
console.log(`inv-c1-client-activation: ${n}/${n} PASS`);
