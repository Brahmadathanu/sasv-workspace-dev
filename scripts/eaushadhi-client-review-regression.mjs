/**
 * Regression acceptance for the independent review of PR #665 (mocked network only, no live probe, no portal action).
 * Each section reproduces a reviewed defect and asserts the corrected behaviour. Run it against the review baseline
 * (EAUSHADHI_PUBLIC_DIR=<baseline>/public) to see the defects, and against this branch to see them corrected.
 *   R1  authoritative worklist status        R2  supporting-document lifecycle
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
  await h.page.waitForSelector('[data-testid="support-card"]');
}
async function chooseAndRegister(h, reason = "Stability study for shelf life") {
  await h.page.setInputFiles("#eapSupportFile", PDF);
  await h.page.waitForSelector('[data-testid="chosen-file"]');
  await h.page.fill("#eapSupportReason", reason);
}

async function r2Documents() {
  // a) after a reload nothing identifies the registered file: no mutating registration may be used to find out
  let h = await launchHarness();
  h.supportState.set(10, "REGISTERED_UNVERIFIED");
  try {
    await h.open();
    await openProduct(h, "Synthetic Proprietary 10", 10);
    await docsTab(h);
    const t = await h.page.innerText('[data-testid="support-card"]');
    check(!/Identify registered file/i.test(t), "R2 there is no identify-by-registration control");
    check(!(await h.page.evaluate(() => document.querySelector('[data-eap-doc="verify"]').disabled)), "R2 a document registered earlier (fresh tab, nothing remembered) can be byte-checked: the server reports which file is current");
    const idText = await h.page.innerText('[data-testid="doc-identity"]');
    check(/support-document.pdf/.test(idText) && /aaaaaaaaaaaa/.test(idText), "R2 the current file name and fingerprint come from the server read");
    check(!(await h.page.evaluate(() => document.getElementById("eapSupportFile").disabled)), "R2 replacing is available and will carry the server-reported current document id");
    check(rpc(h, "rpc_eaushadhi_register_supporting_document_v1").length === 0, "R2 nothing was registered to look something up");
  } finally {
    await h.close();
  }
  // b) register, reload the page, then byte-check without the original file; replacement sends the current asset id
  h = await launchHarness();
  try {
    await h.open();
    await openProduct(h, "Synthetic Proprietary 10", 10);
    await docsTab(h);
    await chooseAndRegister(h);
    await h.page.click('[data-eap-doc="register"]');
    await h.page.waitForFunction(() => /as the current document/i.test(document.querySelector("#eapWsDocs .eap-inline-msg")?.textContent || ""));
    const reg1 = rpc(h, "rpc_eaushadhi_register_supporting_document_v1")[0];
    check(reg1.args.p_expected_current_asset_id === null, "R2 first registration expects no current document", String(reg1.args.p_expected_current_asset_id));
    await h.page.reload({ waitUntil: "load" });
    await h.page.waitForSelector("#programmeView .eap-view");
    await openProduct(h, "Synthetic Proprietary 10", 10);
    await docsTab(h);
    check(!(await h.page.evaluate(() => document.querySelector('[data-eap-doc="verify"]').disabled)), "R2 after a reload the byte check can still be run (no original PDF needed)");
    await h.page.click('[data-eap-doc="verify"]');
    await h.page.waitForSelector(".eap-dialog");
    await h.page.click('[data-dlg-action="ok"]');
    await h.page.waitForFunction(() => /verified/i.test(document.querySelector("#eapWsDocs .eap-inline-msg")?.textContent || ""));
    check(rpc(h, "rpc_eaushadhi_register_supporting_document_v1").length === 1 && h.calls.some((c) => c.name === "edge.verify" && c.args.asset_id === 5001), "R2 verification used the remembered asset id, with no second registration");
    // replacement of a verified document must send the current asset id for optimistic concurrency
    await chooseAndRegister(h, "Replacement study after a reformulation");
    await h.page.click('[data-eap-doc="register"]');
    await sleep(500);
    const reg2 = rpc(h, "rpc_eaushadhi_register_supporting_document_v1")[1];
    check(reg2 && reg2.args.p_expected_current_asset_id === 5001, "R2 replacement sends the current asset id for optimistic concurrency", JSON.stringify(reg2 && reg2.args.p_expected_current_asset_id));
  } finally {
    await h.close();
  }
  // c) a stored object with the same name is never overwritten and nothing is registered
  h = await launchHarness({ handlers: { "storage.upload": () => { throw Object.assign(new Error("The resource already exists"), { statusCode: "409" }); } } });
  try {
    await h.open();
    await openProduct(h, "Synthetic Proprietary 10", 10);
    await docsTab(h);
    await chooseAndRegister(h);
    await h.page.click('[data-eap-doc="register"]');
    await h.page.waitForFunction(() => /not replaced/i.test(document.querySelector("#eapWsDocs .eap-inline-msg")?.textContent || ""));
    check(rpc(h, "rpc_eaushadhi_register_supporting_document_v1").length === 0, "R2 an existing storage object is not overwritten and nothing is registered");
    check(!(await h.page.$('[data-eap-doc="register-stored"]')) && /Rename your file/i.test(await h.page.innerText("#eapWsDocs .eap-inline-msg")), "R2 an object this page did not upload is never adopted: the user is told to rename the file");
  } finally {
    await h.close();
  }
  // d) verification that fails, or that the server does not confirm, never reads as success
  h = await launchHarness({ handlers: { "edge.verify": () => ({ status: 500, body: { ok: false, code: "INTERNAL" } }) } });
  try {
    await h.open();
    await openProduct(h, "Synthetic Proprietary 10", 10);
    await docsTab(h);
    await chooseAndRegister(h);
    await h.page.click('[data-eap-doc="register"]');
    await h.page.waitForFunction(() => /as the current document/i.test(document.querySelector("#eapWsDocs .eap-inline-msg")?.textContent || ""));
    await h.page.click('[data-eap-doc="verify"]');
    await h.page.click('[data-dlg-action="ok"]');
    await h.page.waitForFunction(() => /unknown|could not|rejected|failed/i.test(document.querySelector("#eapWsDocs .eap-inline-msg")?.textContent || ""), null, { timeout: 8000 });
    const m = await h.page.innerText("#eapWsDocs .eap-inline-msg");
    check(!/Document verified/i.test(m) && /Registered, bytes not checked/.test(await h.page.innerText('[data-testid="support-card"]')), "R2 a failed byte check never shows as verified", m);
  } finally {
    await h.close();
  }
  h = await launchHarness({ handlers: { "edge.verify": () => ({ status: 200, body: { ok: true, integrity_status: "VERIFIED_BYTES" } }) } });
  try {
    await h.open();
    await openProduct(h, "Synthetic Proprietary 10", 10);
    await docsTab(h);
    await chooseAndRegister(h);
    await h.page.click('[data-eap-doc="register"]');
    await h.page.waitForFunction(() => /as the current document/i.test(document.querySelector("#eapWsDocs .eap-inline-msg")?.textContent || ""));
    await h.page.click('[data-eap-doc="verify"]');
    await h.page.click('[data-dlg-action="ok"]');
    await h.page.waitForFunction(() => /does not confirm this document as verified/i.test(document.querySelector("#eapWsDocs .eap-inline-msg")?.textContent || ""), null, { timeout: 8000 });
    check(true, "R2 success is only claimed once the server status re-read says verified");
  } finally {
    await h.close();
  }
  // e) concurrent replacement by another editor: the server refuses the stale expectation and the page reloads it
  h = await launchHarness({ handlers: { rpc_eaushadhi_register_supporting_document_v1: () => { throw Object.assign(new Error("STALE_ROW_VERSION: the current supporting document changed; reload and retry"), { code: "P0001" }); } } });
  try {
    await h.open();
    await openProduct(h, "Synthetic Proprietary 10", 10);
    await docsTab(h);
    await chooseAndRegister(h);
    const before = rpc(h, "rpc_eaushadhi_product_readiness_v1").length;
    await h.page.click('[data-eap-doc="register"]');
    await h.page.waitForFunction(() => /changed/i.test(document.querySelector("#eapWsDocs .eap-inline-msg")?.textContent || ""), null, { timeout: 8000 });
    await sleep(300);
    check(rpc(h, "rpc_eaushadhi_product_readiness_v1").length > before, "R2 a concurrent replacement reloads the current status");
  } finally {
    await h.close();
  }
  // f) an ambiguous registration outcome freezes the exact request; the page reads the server first and only then repeats the same request
  let n = 0;
  h = await launchHarness();
  const realRegister = h.table.rpc_eaushadhi_register_supporting_document_v1;
  h.table.rpc_eaushadhi_register_supporting_document_v1 = (args) => { n += 1; if (n === 1) throw new Error("fetch failed"); return realRegister(args); };
  try {
    await h.open();
    await openProduct(h, "Synthetic Proprietary 10", 10);
    await docsTab(h);
    await chooseAndRegister(h);
    await h.page.click('[data-eap-doc="register"]');
    await h.page.waitForSelector('[data-testid="doc-attempt"]', { timeout: 8000 });
    await h.page.waitForFunction(() => !document.querySelector('[data-eap-doc="replay"]')?.disabled, null, { timeout: 8000 });
    check(/not known/i.test(await h.page.innerText("#eapWsDocs")) && !!(await h.page.$('[data-eap-doc="reconcile"]')), "R2 an ambiguous outcome says so and offers a status check first");
    check(await h.page.evaluate(() => document.getElementById("eapSupportReason").disabled && document.getElementById("eapSupportFile").disabled), "R2 the frozen request cannot be edited while it is unresolved");
    await h.page.click('[data-eap-doc="replay"]');
    await h.page.waitForFunction(() => /as the current document/i.test(document.querySelector("#eapWsDocs .eap-inline-msg")?.textContent || ""), null, { timeout: 8000 });
    const regs = rpc(h, "rpc_eaushadhi_register_supporting_document_v1");
    check(regs.length === 2 && JSON.stringify(regs[0].args) === JSON.stringify(regs[1].args), "R2 the replay repeats the exact same request, key and expected document", regs.map((r) => r.args.p_idempotency_key).join(" / "));
    check(h.calls.filter((c) => c.name === "storage.upload").length === 1, "R2 the replay does not upload the file again");
  } finally {
    await h.close();
  }
}

async function r3Refresh() {
  // a) a burst of existing writes causes one coalesced re-read of what is on screen
  let h = await launchHarness();
  try {
    await h.open();
    await openProduct(h, "Synthetic Product 3", 3);
    await h.page.waitForSelector("#eapWsStatus .eap-card");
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
  // b) a failed summary is never read as "zero stale products"
  let fail = true;
  h = await launchHarness();
  const realSummary = h.table.rpc_eaushadhi_programme_summary_v1;
  h.table.rpc_eaushadhi_programme_summary_v1 = () => { if (fail) throw new Error("network down"); return realSummary(); };
  try {
    await h.open();
    await h.page.click('#eaRailList [data-nav="products"]');
    await h.page.click('.eap-viewtabs [data-nav="review"]');
    await h.page.waitForSelector("#eapLane-stale");
    await h.page.click("#eapLane-stale");
    await h.page.waitForSelector("#eapStaleLane .eap-error", { timeout: 8000 });
    const t = await h.page.innerText("#eapStaleLane");
    check(!/No product has changed since approval/.test(t) && /not the same as/i.test(t), "R3 a failed summary is not shown as zero stale products", t);
    fail = false;
    await h.page.click('#eapStaleLane [data-eap-act="retry-stale"]');
    await h.page.waitForFunction(() => !document.querySelector("#eapStaleLane .eap-error"), null, { timeout: 8000 });
    check(!/network down/.test(await h.page.innerText("#eapStaleLane")), "R3 the stale lane recovers when the server answers");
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
  // d) preparation refreshes summary and inventory once
  h = await launchHarness();
  try {
    await h.open();
    await h.page.click('#eaRailList [data-nav="products"]');
    await h.page.waitForSelector(".eap-table--products");
    await h.page.click('[data-eap-act="toggle-select"]');
    await h.page.check("#eapSelectPage");
    await h.page.click('[data-eap-act="open-prepare"]');
    await h.page.fill("#eapPrepReason", "Prepare for the review cycle");
    const s0 = rpc(h, "rpc_eaushadhi_programme_summary_v1").length;
    const i0 = rpc(h, "rpc_eaushadhi_product_inventory_v1").length;
    await h.page.click('[data-dlg-action="go"]');
    await h.page.waitForFunction(() => /Preparation finished|Already prepared/.test(document.querySelector(".eap-dialog-title")?.textContent || ""), null, { timeout: 8000 });
    await sleep(900);
    check(rpc(h, "rpc_eaushadhi_programme_summary_v1").length === s0 + 1 && rpc(h, "rpc_eaushadhi_product_inventory_v1").length === i0 + 1, "R3 preparation refreshes summary and list once each", `summary +${rpc(h, "rpc_eaushadhi_programme_summary_v1").length - s0}, inventory +${rpc(h, "rpc_eaushadhi_product_inventory_v1").length - i0}`);
  } finally {
    await h.close();
  }
}

async function r4Safety() {
  // a) a registration still running when the user opens another product never touches that other workspace
  let h = await launchHarness({ handlers: { rpc_eaushadhi_register_supporting_document_v1: async (args) => { await sleep(1500); return { success: true, product_id: args.p_product_id, stage: "ATTACHMENTS", resulting_row_version: null, validation_result: { valid: true }, blockers: [], resulting_status: "REGISTERED_UNVERIFIED", integrity_state: "REGISTERED_UNVERIFIED", document_asset_id: 7777, replaced_asset_id: null, actor_user_id: "u1", replayed: false, audit_event_id: 1 }; } } });
  try {
    await h.open();
    await openProduct(h, "Synthetic Proprietary 10", 10);
    await docsTab(h);
    await chooseAndRegister(h);
    await h.page.click('[data-eap-doc="register"]');
    await h.page.waitForFunction(() => /Registering/.test(document.querySelector("#eapWsDocs .eap-inline-msg")?.textContent || ""));
    await h.page.click("#backToQueueBtn");
    await openProduct(h, "Synthetic Product 3", 3);
    await sleep(2200);
    const state = await h.page.evaluate(() => ({ msg: document.querySelector("#eapWsDocs .eap-inline-msg")?.textContent || "", pid: document.getElementById("workspaceBadges") ? 1 : 0 }));
    check(!/registered/i.test(state.msg), "R4 a late registration result does not appear on another product's workspace", state.msg);
    const hint = await h.page.evaluate(() => Object.entries(sessionStorage).filter(([k]) => k.startsWith("eaushadhi.supportDocHint")).map(([k]) => k));
    check(hint.length === 0, "R4 nothing about the late result is remembered in the browser tab (the server read is the only identity)", hint.join(","));
    await h.page.click("#backToQueueBtn");
    await openProduct(h, "Synthetic Proprietary 10", 10);
    await docsTab(h);
    check(/No document is registered/.test(await h.page.innerText('[data-testid="doc-identity"]')), "R4 the product it belongs to shows only what the server reports (the late response is not promoted to identity)");
  } finally {
    await h.close();
  }
  // b) double click: one preparation request only
  h = await launchHarness({ handlers: { rpc_eaushadhi_prepare_stage_rows_v1: async (args) => { await sleep(600); return { success: true, product_ids: args.p_product_ids }; } } });
  try {
    await h.open();
    await h.page.click('#eaRailList [data-nav="products"]');
    await h.page.waitForSelector(".eap-table--products");
    await h.page.click('[data-eap-act="toggle-select"]');
    await h.page.check("#eapSelectPage");
    await h.page.click('[data-eap-act="open-prepare"]');
    await h.page.fill("#eapPrepReason", "Prepare for the review cycle");
    await h.page.dblclick('[data-dlg-action="go"]');
    await sleep(1500);
    check(rpc(h, "rpc_eaushadhi_prepare_stage_rows_v1").length === 1, "R4 a double click sends one preparation request", String(rpc(h, "rpc_eaushadhi_prepare_stage_rows_v1").length));
  } finally {
    await h.close();
  }
  // c) sign-out while a request is in flight: the late answer is dropped and nothing sensitive is painted
  h = await launchHarness();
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
      for (const a of ["register", "verify", "register-stored"]) {
        const b = document.createElement("button");
        b.dataset.eapDoc = a;
        b.id = `forged-doc-${a}`;
        document.querySelector("#eaMain").append(b);
      }
    });
    for (const id of ["forged-open-prepare", "forged-toggle-select", "forged-doc-register", "forged-doc-verify", "forged-doc-register-stored"]) await h.page.click(`#${id}`, { force: true });
    await sleep(500);
    check(!(await h.page.$(".eap-dialog")), "R4 a view-only user cannot open the preparation or byte-check dialogs by any route");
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
  h.supportState.set(10, "REGISTERED_UNVERIFIED");
  try {
    await h.open();
    await openProduct(h, "Synthetic Proprietary 10", 10);
    await docsTab(h);
    await shot(h.page, "documents-current-from-server-1440x900", { w: 1440, h: 900 });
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
