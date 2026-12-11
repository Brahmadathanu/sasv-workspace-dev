import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildOverlay, TWINS, FRESH_SKIP } from "./fresh-install-overlay.mjs";

const SRC = "supabase/migrations";
test("overlay builds twins only for the four production-state migrations and leaves everything else byte-identical", () => {
  const out = path.join(mkdtempSync(path.join(os.tmpdir(), "ov-")), "o");
  const man = buildOverlay(SRC, out, {});
  assert.equal(man.length, 4);
  const files = readdirSync(SRC).filter((f) => f.endsWith(".sql"));
  for (const f of files) {
    const a = readFileSync(path.join(SRC, f)), b = readFileSync(path.join(out, f));
    if (TWINS[f]) assert.notDeepEqual(a, b, f); else assert.deepEqual(a, b, f);
  }
});
test("every twin keeps the original body and only adds fresh-skip guards", () => {
  for (const [f, fn] of Object.entries(TWINS)) {
    const o = readFileSync(path.join(SRC, f), "utf8"), t = fn(o);
    assert.ok(t.includes("fresh") , f);
    assert.ok(t.length - o.length < 1200, `${f} twin grew too much`);
    assert.ok(t.includes("RAISE EXCEPTION"), f);
  }
  assert.ok(FRESH_SKIP.includes("inv_movement_line"));
});
test("R45 twin keeps resolver guard text and rule/policy creation", () => {
  const t = TWINS["20261211095115_inv_journal_outward_evidenced_reconciliation.sql"](readFileSync(path.join(SRC, "20261211095115_inv_journal_outward_evidenced_reconciliation.sql"), "utf8"));
  assert.ok(t.includes("R45: keep evidenced stock adjustments with unresolved UOM withheld."));
  assert.ok(t.includes("JOURNAL_LEDGER_STOCK_OUT_ONLY_ADJ"));
});
test("overlay refuses production-looking environments and non-empty output", () => {
  const d = mkdtempSync(path.join(os.tmpdir(), "ov-"));
  assert.throws(() => buildOverlay(SRC, path.join(d, "x"), { SASV_PRODUCTION: "1" }));
  assert.throws(() => buildOverlay(SRC, path.join(d, "y"), { DATABASE_URL: "postgres://x@db.qhmoqtxpeasamtlxaoak.supabase.co/postgres" }));
  writeFileSync(path.join(d, "z.txt"), "x");
  assert.throws(() => buildOverlay(SRC, d, {}));
});
