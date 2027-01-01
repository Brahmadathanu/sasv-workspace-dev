/**
 * Regression acceptance for the independent review of PR #665 (mocked network only, no live probe, no portal action).
 * Each section reproduces a reviewed defect and asserts the corrected behaviour. Run it against the review baseline
 * (EAUSHADHI_PUBLIC_DIR=<baseline>/public) to see the defects, and against this branch to see them corrected.
 *   R2  one collection point for documents (the support-document lifecycle is retired)
 *   R3  refresh and stale-data honesty        R4  asynchronous identity and permission safety
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { launchHarness } from "./eaushadhi-client-browser-harness.mjs";

const SHOTS = process.env.EAUSHADHI_SHOTS || "";
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const shotLog = [];
async function shot(page, name, { w, h }) {
  if (!SHOTS) return;
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: false });
  shotLog.push({ name, viewport: `${w}x${h}`, deviceScaleFactor: 1 });
}

let passed = 0;
const failures = [];
function check(cond, name, detail = "") {
  if (cond) passed += 1;
  else {
    failures.push(`${name}${detail ? ` -- ${detail}` : ""}`);
    console.error("FAIL", name, detail);
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rpc = (h, name) => h.calls.filter((c) => c.name === name);
const PDF = { name: "shelf-life-study.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7\nfixture body\n%%EOF") };


async function waitCells(h, n) {
  await h.page.waitForFunction((count) => document.querySelectorAll("#worklistBody td.eap-wl-cell .eap-badge").length >= count, n, { timeout: 8000 });
}


async function openProduct(h, search, id) {
  await h.page.click('#eaRailList [data-nav="products"]');
  await h.page.waitForSelector(".eap-table--products");
  await h.page.fill("#eapSearch", search);
  await h.page.waitForSelector(`[data-open-product="${id}"]`);
  await h.page.click(`[data-open-product="${id}"]`);
  await h.page.waitForSelector("#eapHeaderStatus .eap-badge");
}
async function docsTab(h) {
  await h.page.click("#wf-tab-evidence");
  await h.page.waitForSelector('[data-testid="documents"]');
}

async function r2Documents() {
  // The programme workspace shows document STATUS only. Nothing in it uploads, registers or byte-checks a file (that is the Documents tab's canonical cards),
  // and the retired shelf-life support document has no card, control, request or stored hint anywhere on the page.
  for (const [name, id] of [["Synthetic Proprietary 10", 10], ["Synthetic Product 3", 3]]) {
    const h = await launchHarness();
    try {
      await h.open();
      await openProduct(h, name, id);
      await docsTab(h);
      const text = await h.page.innerText('[data-testid="documents"]');
      check(!/shelf-life support/i.test(text), `R2 (${id}) no shelf-life support document is shown`);
      check((await h.page.locator('[data-testid="support-card"], #eapSupportFile, #eapSupportReason, [data-eap-doc]').count()) === 0, `R2 (${id}) the programme workspace has no document upload, register or check control`);
      check(/Approved product copy/.test(text), `R2 (${id}) the approved product copy status is shown`);
      check(!h.calls.some((c) => /support|edge\.verify/.test(c.name)), `R2 (${id}) no support-document request was made`);
      const stored = await h.page.evaluate(() => Object.keys(sessionStorage).filter((k) => /supportDocHint/.test(k)));
      check(stored.length === 0, `R2 (${id}) nothing is remembered in the browser tab`);
    } finally {
      await h.close();
    }
  }
}

async function r3Refresh() {
  // a) a burst of existing writes causes one coalesced re-read of what is on screen
  let h = await launchHarness();
  try {
    await h.open();
    await openProduct(h, "Synthetic Product 3", 3);
    await h.page.waitForSelector("#eapWsStatus .eap-board");
    const r0 = rpc(h, "rpc_eaushadhi_product_readiness_v1").length;
    await h.page.evaluate(async () => {
      const api = await import("/shared/js/eaushadhi-review-api.js");
      await Promise.all([api.verifyProduct({ productId: 3, expectedRowVersion: 1 }), api.verifyProduct({ productId: 3, expectedRowVersion: 1 }), api.verifyProduct({ productId: 3, expectedRowVersion: 1 })]).catch(() => {});
    });
    await sleep(1200);
    const r1 = rpc(h, "rpc_eaushadhi_product_readiness_v1").length;
    check(r1 === r0 + 1, "R3 three quick writes cause exactly one readiness re-read", `before=${r0} after=${r1}`);
    // a terminology write refreshes the open workspace too
    await h.page.evaluate(async () => {
      const api = await import("/shared/js/eaushadhi-review-api.js");
      await api.verifyReferenceAlias(1, "DRAFT", 1).catch(() => {});
    });
    await sleep(1200);
    check(rpc(h, "rpc_eaushadhi_product_readiness_v1").length === r1 + 1, "R3 a terminology governance write refreshes the open product status");
  } finally {
    await h.close();
  }
  // b) the old stale lane is retired: Licensed Products is one filterable list with no lanes
  h = await launchHarness();
  try {
    await h.open();
    await h.page.click('#eaRailList [data-nav="products"]');
    await h.page.waitForSelector(".eap-table--products");
    check((await h.page.locator("[data-lane], #eapStaleLane, .eap-viewtabs").count()) === 0, "R3 Licensed Products has no review lanes or view tabs");
  } finally {
    await h.close();
  }
  // c) retained overview figures are labelled as not refreshed after a failed refresh
  let broken = false;
  h = await launchHarness();
  const realSum = h.table.rpc_eaushadhi_programme_summary_v1;
  h.table.rpc_eaushadhi_programme_summary_v1 = () => { if (broken) throw new Error("network down"); return realSum(); };
  try {
    await h.open();
    await h.page.waitForSelector(".eap-insights");
    broken = true;
    await h.page.click('#eaRailList [data-nav="products"]');
    await h.page.click('#eaRailList [data-nav="overview"]');
    await h.page.waitForSelector("#eapOverviewBody .eap-error", { timeout: 8000 });
    check(/Not refreshed/.test(await h.page.innerText("#eapOverviewBody")), "R3 retained figures say they were not refreshed");
  } finally {
    await h.close();
  }
}

async function r4Safety() {
  // c) sign-out while a request is in flight: the late answer is dropped and nothing sensitive is painted
  let h = await launchHarness();
  const realSummary = h.table.rpc_eaushadhi_programme_summary_v1;
  h.table.rpc_eaushadhi_programme_summary_v1 = async () => { await sleep(1200); return realSummary(); };
  try {
    await h.open();
    await sleep(300);
    await h.page.evaluate(() => (window.__authCbs || []).forEach((cb) => cb("SIGNED_OUT")));
    await sleep(1800);
    check(!(await h.page.innerText("#programmeView")).includes("Where every licensed product stands"), "R4 a response that arrives after sign-out is not painted");
  } finally {
    await h.close();
  }
  // d) permission is checked where the action starts, not only by hiding the button
  h = await launchHarness({ roles: { is_verifier: false, is_approver: false, can_edit: false }, canEdit: false });
  try {
    await h.open();
    await openProduct(h, "Synthetic Proprietary 10", 10);
    await docsTab(h);
    await h.page.evaluate(() => {
      for (const a of ["open-prepare", "toggle-select"]) {
        const b = document.createElement("button");
        b.dataset.eapAct = a;
        b.id = `forged-${a}`;
        document.querySelector("#eaMain").append(b);
      }
    });
    for (const id of ["forged-open-prepare", "forged-toggle-select"]) await h.page.click(`#${id}`, { force: true });
    await sleep(500);
    check(!(await h.page.$(".eap-dialog")), "R4 a view-only user cannot open the preparation dialog by any route");
    check(!h.calls.some((c) => /prepare_stage|register_supporting|edge\.verify|storage\.upload/.test(c.name)), "R4 no mutation request leaves the client for a view-only user");
  } finally {
    await h.close();
  }
}


const steps = [r2Documents, r3Refresh, r4Safety].filter((s) => !process.env.ONLY || process.env.ONLY.split(",").includes(s.name));
for (const step of steps) {
  try {
    await step();
  } catch (err) {
    failures.push(`${step.name} threw: ${String(err.message).split("\n")[0]}`);
    console.error("FAIL", step.name, String(err.stack).split("\n").slice(0, 6).join(" | "));
  }
}
if (SHOTS) writeFileSync(join(SHOTS, "review-evidence.json"), JSON.stringify({ shots: shotLog }, null, 2));
console.log(`eaushadhi-client-review-regression: ${passed} checks passed, ${failures.length} failed`);
for (const f of failures) console.log(" -", f);
process.exit(failures.length ? 1 : 0);
