import { PAGE_PATH, startServer } from "./mis-harness.mjs";
import { debtorFixture } from "./ei-debtor-fixture.mjs";
import { stockFixture } from "./ei-stock-fixture.mjs";
import { productionFixture } from "./ei-production-fixture.mjs";

// One in-page fixture: the debtor/KYC contracts plus the synthetic Materials and Finished Goods contracts (?contract=installed|candidate).
const combinedFixture = { toString: () => `(m) => { (${debtorFixture})(m); (${stockFixture})(m); (${productionFixture})("editor", {}); }` };

// Isolated local preview of Executive Intelligence. Loopback only; nothing here publishes the PWA or releases Electron.
//   fixture : in-page synthetic Supabase. Choose the permission contract with ?caps=<preset> (default: full executive).
//   live    : the real client against the real Supabase project; sign in as an account whose rights you want to review (authenticated mode).
const PRESETS = ["full", "finance", "finance-export", "sales", "kyc", "kyc-finance", "kyc-readonly", "view-only", "module-only", "none", "full-no-master-edit", "full-no-lifecycle"];
const mode = process.argv[2];
if (!["fixture", "live"].includes(mode)) {
  console.error("Usage: node scripts/mis-c1/serve-ei-preview.mjs fixture|live [port]");
  process.exitCode = 1;
} else {
  const port = Number(process.argv[3] || (mode === "fixture" ? 5181 : 5180));
  const { base } = await startServer({ port, fixture: mode === "fixture" ? combinedFixture : undefined });
  console.log(`${mode} preview: ${base}${PAGE_PATH}`);
  if (mode === "fixture") {
    for (const preset of PRESETS) console.log(`  ${preset.padEnd(20)} ${base}${PAGE_PATH}?caps=${preset}#overview`);
    console.log(`  Materials/Finished Goods, installed contract only : ${base}${PAGE_PATH}?contract=installed#inventory`);
    console.log(`  Materials/Finished Goods, CANDIDATE contract (synthetic, not installed): ${base}${PAGE_PATH}?contract=candidate#inventory`);
  }
  else console.log("  Sign in with each account class (full, one lens, KYC-only, view-only, module-only, no access) and revoke a right in Admin Console to see it removed on Refresh or on return to the tab.");
}
