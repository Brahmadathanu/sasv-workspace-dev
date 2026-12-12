import { startServer } from "./mis-harness.mjs";
import { kycWorkbenchFixture } from "./ei-debtor-kyc-workbench-fixture.mjs";
// Local preview of the standalone Debtor KYC workbench against a synthetic server. Loopback only.
const port = Number(process.argv[2] || 5192);
const { base } = await startServer({ port, fixture: { toString: () => `() => (${kycWorkbenchFixture})()` } });
console.log(`kyc fixture preview: ${base}/shared/debtor-kyc.html?caps=marketing`);
for (const caps of ["marketing", "supervisor", "viewonly", "finance", "ei-full", "none", "error"]) console.log(`  ${caps.padEnd(11)} ${base}/shared/debtor-kyc.html?caps=${caps}`);
