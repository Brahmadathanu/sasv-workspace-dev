// Guards that no later migration redefines the day-ingest or reclassify function without the spray processing hook.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const dir = "supabase/migrations";
const after = "20261211160000";
const files = fs.readdirSync(dir).filter((f) => f > after && f.endsWith(".sql"));
test("migrations after the spray change keep the processing-receipts hook", () => {
  for (const f of files) {
    const t = fs.readFileSync(`${dir}/${f}`, "utf8");
    for (const fn of ["ingest_inv_movement_day", "inv_reclassify_movements"]) {
      if (new RegExp(`create\s+or\s+replace\s+function\s+(public\.)?${fn}\b`, "i").test(t)) {
        assert.ok(t.includes("inv_movement_apply_processing_receipts"), `${f} redefines ${fn} without the spray hook`);
      }
    }
  }
});
test("spray migration retains the hook anchors and does not touch the resolver", () => {
  const t = fs.readFileSync(`${dir}/20261211160000_inv_spray_processing_receipt_classification.sql`, "utf8");
  assert.ok(t.includes("inv_movement_apply_processing_receipts"));
  assert.ok(!/create\s+or\s+replace\s+function\s+(public\.)?inv_movement_resolve_line/i.test(t));
});
