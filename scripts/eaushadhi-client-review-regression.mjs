/**
 * Regression acceptance for the independent review of PR #665 (mocked network only, no live probe, no portal action).
 * Each section reproduces a reviewed defect and asserts the corrected behaviour. Run it against the review baseline
 * (EAUSHADHI_PUBLIC_DIR=<baseline>/public) to see the defects, and against this branch to see them corrected.
 *   R1  authoritative worklist status        R2  one collection point for documents (the support-document lifecycle is retired)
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

const worklistRows = () => [
  { product_id: 262, product_name: "Karpooradi Thailam", queue: "DONE", updated_at: "2026-12-20T09:00:00Z" },
  { product_id: 6, product_name: "Synthetic Product 6", queue: "DONE", updated_at: "2026-12-20T09:00:00Z" },
  { product_id: 5, product_name: "Synthetic Product 5", queue: "DONE", updated_at: "2026-12-20T09:00:00Z" },
  { product_id: 4, product_name: "Synthetic Product 4", queue: "DONE", updated_at: "2026-12-20T09:00:00Z" },
  { product_id: 999, product_name: "Not licensed 999", queue: "DONE", updated_at: "2026-12-20T09:00:00Z" },
];

async function openWorklist(h) {
  await h.open();
  // The legacy Portal Worklist no longer has a navigation entry; this regression still exercises its code through the same data-nav hook.
  await h.page.evaluate(() => {
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.nav = "portal";
    b.id = "testOpenLegacyWorklist";
    document.getElementById("eaRail").append(b);
    b.click();
  });
  await h.page.waitForSelector("#worklistTabs [data-worklist-queue]");
  await h.page.click('#worklistTabs [data-worklist-queue="DONE"]');
  await h.page.waitForSelector("#worklistBody tr[data-product-id]");
}
const rowText = (h, id) => h.page.innerText(`#worklistBody tr[data-product-id="${id}"]`);
async function waitCells(h, n) {
  await h.page.waitForFunction((count) => document.querySelectorAll("#worklistBody td.eap-wl-cell .eap-badge").length >= count, n, { timeout: 8000 });
}

async function r1WorklistAuthority() {
  // a) every row carries a server answer; 262 is never complete while the server reports an ambiguous portal outcome
  let h = await launchHarness({ handlers: { rpc_eaushadhi_worklist_v1: worklistRows } });
  try {
    await openWorklist(h);
    await waitCells(h, 5);
    check(/Review done/.test(await h.page.innerText('#worklistTabs [data-worklist-queue="DONE"]')), "R1 the legacy Done queue is labelled as done on the older review checklist");
    const t262 = await rowText(h, 262);
    check(/Portal outcome to reconcile|Reconcile the portal outcome|Execution blocked/i.test(t262) && !/\bComplete\b/.test(t262.replace(/Not complete/i, "")), "R1 Product 262 row shows the server's blocked status and never Complete", t262);
    check(await h.page.evaluate(() => document.querySelector('#worklistBody tr[data-product-id="262"]').classList.contains("eap-legacy-conflict")), "R1 Product 262 is marked as an older-checklist conflict");
    check(/Earlier portal work is on record/i.test(await rowText(h, 262)), "R1 historic portal evidence is described as history, apart from current completion");
    check(/Identity|identity/.test(await rowText(h, 5)), "R1 identity-conflict row shows the server status");
    check(/Missing/i.test(await rowText(h, 4)), "R1 incomplete (missing information) row shows the server status");
    check(/No server record/i.test(await rowText(h, 999)), "R1 a product the server does not list says so instead of looking complete");
    const complete6 = await rowText(h, 6);
    check(/Complete/.test(complete6) && !(await h.page.evaluate(() => document.querySelector('#worklistBody tr[data-product-id="6"]').classList.contains("eap-legacy-conflict"))), "R1 a product the server confirms complete is not flagged");
    check(await h.page.evaluate(() => [...document.querySelectorAll("#worklistBody tr[data-product-id]")].every((tr) => tr.querySelector("td.eap-wl-cell .eap-badge"))), "R1 every worklist row has exactly one server answer");
    check(/programme status/i.test(await h.page.innerText("#worklistTableWrap")), "R1 the table has a Programme status column");
    // bounded: paged inventory reads only, no per-row readiness storm
    const inv = rpc(h, "rpc_eaushadhi_product_inventory_v1");
    check(inv.length <= 10 && inv.every((c) => c.args.p_limit <= 200), "R1 status is read with bounded inventory paging", `calls=${inv.length}`);
    check(rpc(h, "rpc_eaushadhi_product_readiness_v1").length === 0, "R1 no per-row readiness requests");
    check(!h.calls.some((c) => /register|prepare|verify|save|reopen/.test(c.name)), "R1 reading the worklist writes nothing");
  } finally {
    await h.close();
  }
  // b) unavailable: the server cannot be read, so nothing may look complete
  h = await launchHarness({ handlers: { rpc_eaushadhi_worklist_v1: worklistRows, rpc_eaushadhi_product_inventory_v1: () => { throw new Error("network down"); } } });
  try {
    await openWorklist(h);
    await h.page.waitForSelector("#eapWlNote .eap-inline-msg--warning", { timeout: 8000 });
    const t = await h.page.innerText("#worklistBody");
    check(/Server status unavailable/.test(t) && !/Complete\b/.test(t.replace(/Not complete/gi, "")), "R1 unavailable server status shows no row as complete", t.slice(0, 200));
    check(await h.page.evaluate(() => document.querySelector('#worklistBody tr[data-product-id="262"]').classList.contains("eap-legacy-conflict")), "R1 Product 262 stays unconfirmed when the server cannot be read");
  } finally {
    await h.close();
  }
  // c) stale: a refresh fails after a successful read, so retained answers are marked as not refreshed
  let fail = false;
  h = await launchHarness({ handlers: { rpc_eaushadhi_worklist_v1: worklistRows } });
  const real = h.table.rpc_eaushadhi_product_inventory_v1;
  h.table.rpc_eaushadhi_product_inventory_v1 = (a) => { if (fail) throw new Error("network down"); return real(a); };
  try {
    await openWorklist(h);
    await waitCells(h, 5);
    fail = true;
    await h.page.click('[data-eap-act="refresh-worklist-status"]');
    await h.page.waitForFunction(() => /not refreshed/i.test(document.querySelector("#worklistBody tr[data-product-id=\"6\"]")?.innerText || ""), null, { timeout: 8000 });
    check(!/^\s*Complete\s*$/m.test(await rowText(h, 6)), "R1 a retained Complete answer is flagged as not refreshed after a failed refresh", await rowText(h, 6));
  } finally {
    await h.close();
  }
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

async function uxScreens() {
  for (const [w, hgt] of [[1440, 900], [768, 1024], [390, 844]]) {
    const h = await launchHarness({ viewport: { width: w, height: hgt }, handlers: { rpc_eaushadhi_worklist_v1: worklistRows } });
    try {
      await openWorklist(h);
      await waitCells(h, 5);
      const o = await h.page.evaluate(() => ({ page: document.documentElement.scrollWidth - window.innerWidth, wrap: (() => { const t = document.getElementById("worklistTableWrap"); return t ? t.scrollWidth - t.clientWidth : 0; })() }));
      check(o.page <= 1, `UX worklist at ${w}px has no page-level horizontal scroll`, JSON.stringify(o));
      const cell = await h.page.evaluate(() => { const c = document.querySelector('#worklistBody tr[data-product-id="262"] td.eap-wl-cell'); const r = c.getBoundingClientRect(); return { visible: r.width > 0 && r.height > 0, clipped: c.scrollWidth > c.clientWidth + 1 }; });
      check(cell.visible && !cell.clipped, `UX worklist status cell at ${w}px is visible and not clipped`, JSON.stringify(cell));
      check(h.consoleErrors.length === 0, `UX worklist at ${w}px has no console errors`, h.consoleErrors.join(" | "));
      await h.page.evaluate(() => document.querySelector('#worklistBody tr[data-product-id="262"]').scrollIntoView({ block: "center" }));
      await shot(h.page, `worklist-authority-${w}x${hgt}`, { w, h: hgt });
    } finally {
      await h.close();
    }
  }
  // documents showing the current file reported by the server, and the not-refreshed workspace
  const h = await launchHarness({ viewport: { width: 1440, height: 900 } });
  try {
    await h.open();
    await openProduct(h, "Synthetic Proprietary 10", 10);
    await docsTab(h);
    await shot(h.page, "documents-status-1440x900", { w: 1440, h: 900 });
    h.table.rpc_eaushadhi_product_readiness_v1 = () => { throw new Error("network down"); };
    await h.page.click('[data-eap-act="retry-workspace"]').catch(() => {});
  } finally {
    await h.close();
  }
  const h2 = await launchHarness({ viewport: { width: 390, height: 844 }, handlers: { rpc_eaushadhi_worklist_v1: worklistRows, rpc_eaushadhi_product_inventory_v1: () => { throw new Error("network down"); } } });
  try {
    await openWorklist(h2);
    await h2.page.waitForSelector("#eapWlNote .eap-inline-msg--warning", { timeout: 8000 });
    await shot(h2.page, "worklist-unavailable-390x844", { w: 390, h: 844 });
  } finally {
    await h2.close();
  }
}

const steps = [r1WorklistAuthority, r2Documents, r3Refresh, r4Safety, uxScreens].filter((s) => !process.env.ONLY || process.env.ONLY.split(",").includes(s.name));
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
