// Fresh-install overlay builder (disposable databases only). See docs/inventory-consumption-integrity/FRESH_INSTALL_MIGRATION_DESIGN.md.
// Production migration files are never modified: twins are derived from them in memory and written to a NEW, empty directory.
// A twin behaves exactly like its original whenever inv_movement_line holds data (so it is harmless if replayed on production);
// it only differs on a database that has no ingested movement lines, where the original would abort on its exact-population assertions.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, copyFileSync } from "node:fs";
import path from "node:path";

export const FRESH_SKIP = "IF NOT EXISTS (SELECT 1 FROM public.inv_movement_line) THEN RAISE NOTICE 'fresh-install overlay: production-state migration skipped (no ingested movement lines)'; RETURN; END IF;";
const R45_PRE = "  IF NOT EXISTS (SELECT 1 FROM app_private.inv_journal_recovery_control_20261210";
const R45_POP = "  IF (SELECT count(*) FROM _r45_target)<>285";
const R45_UPD = "  IF n<>284 THEN RAISE EXCEPTION 'R45 unexpected update count %',n; END IF;";

export const TWINS = Object.freeze({
  "20261211095115_inv_journal_outward_evidenced_reconciliation.sql": (s) => {
    let o = s;
    o = rep(o, "  n integer;\n", "  n integer;\n  fresh boolean;\n");
    o = rep(o, "  PERFORM pg_advisory_xact_lock(60120261205::bigint);\n", "  PERFORM pg_advisory_xact_lock(60120261205::bigint);\n  fresh := NOT EXISTS (SELECT 1 FROM public.inv_movement_line WHERE voucher_type='Journal' AND direction='OUT' AND voucher_shape='OUT_ONLY');\n");
    o = rep(o, R45_PRE, "  IF NOT fresh AND (NOT EXISTS (SELECT 1 FROM app_private.inv_journal_recovery_control_20261210");
    o = rep(o, "    OR EXISTS (SELECT 1 FROM public.etl_jobs WHERE status::text IN ('queued','running','in_progress'))\n  THEN RAISE EXCEPTION 'R45 recovery/idle precondition failed'; END IF;",
      "    OR EXISTS (SELECT 1 FROM public.etl_jobs WHERE status::text IN ('queued','running','in_progress')))\n  THEN RAISE EXCEPTION 'R45 recovery/idle precondition failed'; END IF;");
    o = rep(o, R45_POP, "  IF NOT fresh AND ((SELECT count(*) FROM _r45_target)<>285");
    o = rep(o, "     OR (SELECT count(*) FROM _r45_target WHERE item_category_code='IND')<>1\n  THEN RAISE EXCEPTION 'R45 exact evidence population changed'; END IF;",
      "     OR (SELECT count(*) FROM _r45_target WHERE item_category_code='IND')<>1)\n  THEN RAISE EXCEPTION 'R45 exact evidence population changed'; END IF;");
    o = rep(o, R45_UPD, "  IF NOT fresh AND n<>284 THEN RAISE EXCEPTION 'R45 unexpected update count %',n; END IF;");
    return o;
  },
  "20261211120000_inv_cinnamon_leaf_oil_default_uom_kg.sql": (s) => afterBegin(s),
  "20261211150000_inv_red_white_cap_shell_identity_separation.sql": (s) => afterBegin(s),
  "20261211170000_inv_tracked_receipt_invoice_exact_groups.sql": (s) => afterBegin(s),
});

function rep(s, a, b) {
  const n = s.split(a).length - 1;
  if (n !== 1) throw new Error(`overlay anchor not unique (${n}): ${a.slice(0, 60)}`);
  return s.replace(a, () => b);
}
function afterBegin(s) {
  const m = s.match(/\nBEGIN\n/);
  if (!m) throw new Error("no BEGIN anchor");
  return s.replace("\nBEGIN\n", () => `\nBEGIN\n  ${FRESH_SKIP}\n`);
}
export const sha = (b) => createHash("sha256").update(b).digest("hex");

export function buildOverlay(srcDir, outDir, env = process.env) {
  if (env.SASV_PRODUCTION === "1" || /qhmoqtxpeasamtlxaoak/.test(env.DATABASE_URL ?? "") || /supabase\.co/.test(env.DATABASE_URL ?? ""))
    throw new Error("fresh-install overlay refuses to run against a production-looking environment");
  if (existsSync(outDir) && readdirSync(outDir).length) throw new Error("overlay output directory must be new/empty");
  mkdirSync(outDir, { recursive: true });
  const manifest = [];
  for (const f of readdirSync(srcDir).filter((x) => x.endsWith(".sql")).sort()) {
    const src = path.join(srcDir, f);
    if (TWINS[f]) {
      const orig = readFileSync(src, "utf8");
      const twin = TWINS[f](orig);
      writeFileSync(path.join(outDir, f), twin);
      manifest.push({ file: f, original_sha256: sha(Buffer.from(orig)), twin_sha256: sha(Buffer.from(twin)) });
    } else copyFileSync(src, path.join(outDir, f));
  }
  writeFileSync(path.join(outDir, "..overlay-manifest.json"), JSON.stringify({ twins: manifest }, null, 1));
  return manifest;
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, "/")}` || process.argv[1]?.endsWith("fresh-install-overlay.mjs")) {
  const [src = "supabase/migrations", out] = process.argv.slice(2);
  if (!out) { console.error("usage: node scripts/fresh-install-overlay.mjs <srcDir> <newOutDir>"); process.exit(2); }
  console.log(JSON.stringify(buildOverlay(src, out), null, 1));
}
