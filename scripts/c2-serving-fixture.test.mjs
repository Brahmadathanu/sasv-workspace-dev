// Runs the C2 serving-layer mutation tests (invalidation, expiry, fallback, failed refresh, single-flight) on a DISPOSABLE
// PostgreSQL cluster built from the repository migration bytes. Never touches production. Skips only when PostgreSQL 16 is absent.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";

const root = new URL("..", import.meta.url).pathname;
const mig = readFileSync(`${root}supabase/migrations/20261211220000_inv_c2_serving_layer.sql`);
test("serving migration bytes match the protected pin", () => {
  const guard = readFileSync(`${root}scripts/lib/pec-protected-path-guard.mjs`, "utf8");
  assert.ok(guard.includes(createHash("sha256").update(mig).digest("hex")));
});
test("rollback script removes every serving-layer object", () => {
  const rb = readFileSync(`${root}docs/inventory-consumption-integrity/prepared/R54_C2_SERVING_LAYER_ROLLBACK.sql`, "utf8");
  for (const o of ["inv_c2_serving_refresh", "inv_c2_serving_invalidate", "inv_c2_serving_fingerprint", "inv_c2_serving_state", "inv_c2_serving_invalidate_ins", "inv_c2_serving_invalidate_upd", "inv_c2_serving_invalidate_del", "inv_c2_serving_refresh'", "20261211220000"]) assert.ok(rb.includes(o), o);
});
test("fixture suite passes on a disposable PostgreSQL cluster", { skip: !existsSync(`${process.env.SASV_PGBIN || "/usr/lib/postgresql/16/bin"}/psql`) && "postgresql-16 not installed" }, () => {
  const r = spawnSync("bash", [`${root}scripts/c2-serving-fixture/run.sh`, root], { encoding: "utf8" });
  const out = r.stdout + r.stderr;
  assert.equal(r.status, 0, out);
  assert.equal((out.match(/PASS:/g) || []).length, 52, out);
  assert.doesNotMatch(out, /FAIL/);
});
