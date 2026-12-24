/**
 * e-Aushadhi supporting-document acceptance against the deployed canonical read (PWA first, mocked network only).
 * Real page in Chromium, local static server, in-page supabase stub, fail-closed network guard. No live probe, no
 * production request, no portal action. Each scenario uses the exact deployed protocol: the product readiness RPC carries
 * attachment_status.supporting_document_detail; registration uses the existing nine parameters; verification uses the
 * existing Edge function with the current asset id.
 *   EAUSHADHI_BROWSER_PATH  chromium executable     EAUSHADHI_SHOTS=<dir>  also write screenshots there
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { launchHarness } from "./eaushadhi-client-browser-harness.mjs";
import * as F from "./eaushadhi-client-fixtures.mjs";

const SHOTS = process.env.EAUSHADHI_SHOTS || "";
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
let passed = 0;
const failures = [];
const shotLog = [];
function check(cond, name, detail = "") {
  if (cond) passed += 1;
  else {
    failures.push(`${name}${detail ? ` -- ${detail}` : ""}`);
    console.error("FAIL", name, detail);
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rpc = (h, name) => h.calls.filter((c) => c.name === name);
const REG = "rpc_eaushadhi_register_supporting_document_v1";
const READ = "rpc_eaushadhi_product_readiness_v1";
const PDF = { name: "shelf-life-study.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7\nfixture body\n%%EOF") };
const LONG = `${"very-long-supporting-document-name-".repeat(4)}final.pdf`;

/** On a phone the section tabs are a drop-down; on wider screens they are buttons. */
async function gotoTab(page, tab) {
  if (await page.locator("#eapTabSelect").isVisible()) await page.selectOption("#eapTabSelect", tab);
  else await page.click(`#wf-tab-${tab}`);
}

async function shot(page, name, vp) {
  if (!SHOTS) return;
  await page.screenshot({ path: join(SHOTS, `${name}.png`) });
  shotLog.push({ name, viewport: vp });
}
/** What a person sees after scrolling to `selector`: the real viewport, never a clipped element capture. */
async function scrolledShot(page, selector, name, vp) {
  const el = page.locator(selector).first();
  if (!(await el.count())) return false;
  // Scroll only what a person can scroll: the nearest scrollable ancestor (the workspace). scrollIntoView would also move the
  // overflow:hidden app-shell ancestors, which no user can do, and produce a misleading blank-space capture.
  await el.evaluate((node) => {
    let sc = node.parentElement;
    while (sc && !/(auto|scroll)/.test(getComputedStyle(sc).overflowY)) sc = sc.parentElement;
    if (!sc) return;
    sc.scrollTop += node.getBoundingClientRect().top - sc.getBoundingClientRect().top;
  });
  await sleep(150);
  if (SHOTS) {
    await page.screenshot({ path: join(SHOTS, `${name}.png`) });
    shotLog.push({ name, viewport: vp, scrolledTo: selector });
  }
  return true;
}
async function openProduct(h, search, id) {
  if (await h.page.locator("#eaNavSelBtn").isVisible()) {
    await h.page.click("#eaNavSelBtn");
    await h.page.click("#eaOpt-products");
  } else await h.page.click('#eaRailList [data-nav="products"]');
  await h.page.waitForSelector(".eap-table--products, .eap-cards");
  await h.page.fill("#eapSearch", search);
  await h.page.waitForSelector(`[data-open-product="${id}"]`);
  await h.page.click(`[data-open-product="${id}"]`);
  await h.page.waitForSelector("#eapHeaderStatus .eap-badge");
  await gotoTab(h.page, "evidence");
  await h.page.waitForSelector('[data-testid="support-card"]');
}
async function back(h) {
  await h.page.click("#backToQueueBtn");
  await h.page.waitForSelector("#programmeView .eap-view");
}
const card = (h) => h.page.innerText('[data-testid="support-card"]');
const msg = (h) => h.page.innerText('#eapWsDocs [data-testid="doc-message"]').catch(() => "");
const has = (h, sel) => h.page.$(sel).then(Boolean);
const mutating = (h) => h.page.evaluate(() => [...document.querySelectorAll("#eapWsDocs [data-eap-doc]")].map((b) => b.dataset.eapDoc + (b.disabled ? ":disabled" : "")));
async function choose(h, reason = "Stability study for shelf life", file = PDF) {
  await h.page.setInputFiles("#eapSupportFile", file);
  await h.page.waitForSelector('[data-testid="chosen-file"]');
  await h.page.fill("#eapSupportReason", reason);
}
/** Re-read the workspace the way the page's own retry control does (a plain click works while a modal is open). */
async function refreshWorkspace(h) {
  await h.page.evaluate(() => {
    const b = document.createElement("button");
    b.dataset.eapAct = "retry-workspace";
    b.id = "forced-refresh";
    document.getElementById("eaMain").append(b);
    b.click();
    b.remove();
  });
}
async function withHarness(opts, fn) {
  const h = await launchHarness(opts);
  try {
    await h.open();
    await fn(h);
    check(h.blocked.length === 0, "no request left the local origin", h.blocked.join(","));
    // The browser itself logs every non-2xx fetch and the app logs the (handled) governed-upload refusal; those are the scenario, not defects.
    const unexpected = h.consoleErrors.filter((e) => !/Failed to load resource: the server responded with a status of (4|5)\d\d/.test(e) && !/\[eaushadhi\] storage\.upload failed/.test(e));
    check(unexpected.length === 0, "no unexpected console errors", unexpected.slice(0, 2).join(" | "));
  } catch (err) {
    failures.push(`scenario threw: ${String(err.message).split("\n")[0]}`);
    console.error("FAIL scenario", String(err.stack).split("\n").slice(0, 5).join(" | "));
  } finally {
    await h.close();
  }
}

/* ---- D1: fresh session, viewer and editor read the same canonical evidence; byte check needs no original PDF ---- */
async function d1FreshSession() {
  const seeded = (h) => {
    h.supportState.set(10, "REGISTERED_UNVERIFIED");
    Object.assign(h.docs.get(10).current, { asset_id: 7301, original_file_name: LONG, file_size_bytes: 123456, claimed_sha256: "c0ffee".padEnd(64, "1") });
    h.docs.get(10).history = [F.supportHistory({ asset_id: 7200, original_file_name: "older-study.pdf" })];
  };
  await withHarness({ roles: { is_verifier: false, is_approver: false, can_edit: false }, canEdit: false }, async (h) => {
    seeded(h);
    await openProduct(h, "Synthetic Proprietary 10", 10);
    const t = await card(h);
    check(t.includes(LONG) && /c0ffee111111/.test(t) && /120\.6 KiB/.test(t) && /older-study\.pdf/.test(t), "viewer reads current file name, size, short digest and history from the server");
    check((await mutating(h)).length === 0 && !(await has(h, "#eapSupportFile")), "viewer has no mutation control");
    check(/view-only/i.test(t), "viewer is told why");
    // a direct handler attempt (hidden button injected into the DOM) is refused and sends nothing
    await h.page.evaluate(() => { const b = document.createElement("button"); b.dataset.eapDoc = "verify"; b.textContent = "x"; document.getElementById("eapWsDocs").append(b); b.click(); });
    await sleep(400);
    check(!h.calls.some((c) => c.name === "edge.verify") && rpc(h, REG).length === 0, "a forged verify/register click from a viewer sends no request");
    await shot(h.page, "support-viewer-1440x900", "1440x900");
  });
  await withHarness({}, async (h) => {
    seeded(h);
    await openProduct(h, "Synthetic Proprietary 10", 10);
    const before = rpc(h, READ).length;
    check(rpc(h, REG).length === 0, "opening the workspace performs no registration or write");
    await h.page.click('[data-eap-doc="verify"]');
    await h.page.waitForSelector(".eap-dialog");
    check(/very-long-supporting-document-name/.test(await h.page.innerText(".eap-dialog")), "the confirmation names the exact current file");
    await h.page.click('[data-dlg-action="ok"]');
    await h.page.waitForFunction(() => /as verified/i.test(document.querySelector('#eapWsDocs [data-testid="doc-message"]')?.textContent || ""), null, { timeout: 8000 });
    const ev = h.calls.filter((c) => c.name === "edge.verify");
    check(ev.length === 1 && ev[0].args.asset_id === 7301 && ev[0].args.product_id === 10, "the Edge call targets exactly the server-reported current asset");
    check(/Bearer /.test(ev[0].headers.authorization || "") && !/service/i.test(JSON.stringify(ev[0].headers)), "the call carries the user's JWT and no service credential");
    check(rpc(h, READ).length > before, "success followed a fresh product read");
    check(/Verified/.test(await h.page.innerText('[data-testid="doc-identity"]')) && /by you/.test(await h.page.innerText('[data-testid="doc-identity"]')), "verification attribution comes from the re-read evidence");
    check(!(await has(h, '[data-eap-doc="verify"]')), "the byte check control is gone once the server reports Verified");
  });
}

/* ---- D2: Classical, first Proprietary, replacement, and the response is never promoted to identity ---- */
async function d2Registration() {
  await withHarness({}, async (h) => {
    await openProduct(h, "Synthetic Product 3", 3);
    const t = await card(h);
    check(/Not required/.test(t) && (await mutating(h)).length === 0, "Classical: not required, no actions");
  });
  await withHarness({}, async (h) => {
    await openProduct(h, "Synthetic Proprietary 10", 10);
    check(/No document is registered/.test(await card(h)), "first Proprietary: nothing registered");
    await choose(h);
    await h.page.click('[data-eap-doc="register"]');
    await h.page.waitForFunction(() => /as the current document/i.test(document.querySelector('#eapWsDocs [data-testid="doc-message"]')?.textContent || ""), null, { timeout: 8000 });
    const reg = rpc(h, REG)[0];
    check(Object.keys(reg.args).length === 9 && reg.args.p_expected_current_asset_id === null && reg.args.p_storage_path === "supporting-document/10/shelf-life-study.pdf", "first registration: nine parameters, expected current null, governed path");
    check(/shelf-life-study\.pdf/.test(await card(h)) && /Not verified/.test(await card(h)), "after registration the card shows the server-observed current file, unverified");
    // replacement carries the exact current id
    await choose(h, "Replacement study after reformulation", { ...PDF, name: "shelf-life-study-v2.pdf" });
    await h.page.click('[data-eap-doc="register"]');
    await sleep(600);
    const regs = rpc(h, REG);
    check(regs.length === 2 && regs[1].args.p_expected_current_asset_id === 5001, "replacement expects the exact current asset id read from the server", JSON.stringify(regs[1]?.args.p_expected_current_asset_id));
    check(/1 earlier|shelf-life-study\.pdf/.test(await h.page.innerText('[data-testid="doc-history"]')), "the replaced file moves to read-only history");
    check(!(await h.page.evaluate(() => [...document.querySelectorAll('[data-testid="doc-history"] [data-eap-doc]')].length)), "history entries are never actionable");
  });
  // the registration response is not an authority for which document is current
  await withHarness({}, async (h) => {
    const real = h.table[REG];
    h.table[REG] = (args) => ({ ...real(args), document_asset_id: 9999 });
    await openProduct(h, "Synthetic Proprietary 10", 10);
    await choose(h);
    await h.page.click('[data-eap-doc="register"]');
    await h.page.waitForFunction(() => /accepted for document 9999/i.test(document.querySelector('#eapWsDocs [data-testid="doc-message"]')?.textContent || ""), null, { timeout: 8000 });
    check(!/document 9999/.test(await h.page.innerText('[data-testid="doc-identity"]')), "a response asset id that the server read does not show is never displayed as current");
  });
  // double click registers once; a name collision never adopts an object this page did not upload
  await withHarness({}, async (h) => {
    await openProduct(h, "Synthetic Proprietary 10", 10);
    await choose(h);
    await h.page.evaluate(() => { const b = document.querySelector('[data-eap-doc="register"]'); b.click(); b.click(); });
    await sleep(1200);
    check(rpc(h, REG).length === 1 && h.calls.filter((c) => c.name === "storage.upload").length === 1, "double click sends exactly one upload and one registration");
  });
  await withHarness({ handlers: { "storage.upload": () => { throw Object.assign(new Error("The resource already exists"), { statusCode: "409" }); } } }, async (h) => {
    await openProduct(h, "Synthetic Proprietary 10", 10);
    await choose(h);
    await h.page.click('[data-eap-doc="register"]');
    await h.page.waitForFunction(() => /Rename your file/i.test(document.querySelector('#eapWsDocs [data-testid="doc-message"]')?.textContent || ""));
    check(rpc(h, REG).length === 0 && !(await has(h, '[data-eap-doc="register-stored"]')), "upload collision registers nothing and offers no adoption");
  });
}

/* ---- D3: unavailable, unconfirmed, malformed, contradictory, identity conflict, history shapes ---- */
async function d3Unavailable() {
  const reasons = ["SCOPE_UNCONFIRMED", "CLASSIFICATION_UNCONFIRMED", "CURRENT_MAPPING_CONFLICT", "ASSET_UNAVAILABLE", "INTEGRITY_UNAVAILABLE"];
  await withHarness({}, async (h) => {
    for (const reason of reasons) {
      h.detailOverrides.set(10, (r) => ({ ...r, attachment_status: { ...r.attachment_status, supporting_document_detail: F.supportDetail({ applies: reason === "CLASSIFICATION_UNCONFIRMED" ? null : true, available: false, unavailable_reason: reason }) } }));
      await openProduct(h, "Synthetic Proprietary 10", 10);
      check((await has(h, '[data-testid="support-unavailable"]')) && (await mutating(h)).length === 0 && !(await has(h, "#eapSupportFile")), `${reason}: unavailable with no mutation control`);
      check(!/Not required|Classical products/.test(await card(h)), `${reason}: never reads as Classical or not required`);
      await back(h);
    }
    // unknown reason fails closed
    h.detailOverrides.set(10, (r) => ({ ...r, attachment_status: { ...r.attachment_status, supporting_document_detail: F.supportDetail({ available: false, unavailable_reason: "NEW_REASON" }) } }));
    await openProduct(h, "Synthetic Proprietary 10", 10);
    check(/could not be understood/i.test(await card(h)) && (await mutating(h)).length === 0, "an unknown reason is unavailable and fail closed");
    await back(h);
    // state/detail contradiction
    h.detailOverrides.set(10, (r) => ({ ...r, attachment_status: { ...r.attachment_status, supporting_document_detail: F.supportDetail({ current: F.supportCurrent() }) } }));
    await openProduct(h, "Synthetic Proprietary 10", 10);
    check(/do not agree with the status/i.test(await card(h)) && (await mutating(h)).length === 0, "a detail that contradicts the canonical state is unavailable");
    await back(h);
    // malformed objects: product-level contract error with retry, no document control
    for (const [name, mut] of [
      ["extra field", (d) => ({ ...d, bucket: "x" })],
      ["missing detail", () => undefined],
      ["bad asset id", () => F.supportDetail({ current: { ...F.supportCurrent(), asset_id: 0 } })],
      ["bad digest", () => F.supportDetail({ current: { ...F.supportCurrent(), claimed_sha256: "xyz" } })],
      ["history over 20", () => F.supportDetail({ history: Array.from({ length: 21 }, (_, i) => F.supportHistory({ asset_id: 100 + i })) })],
    ]) {
      h.detailOverrides.set(10, (r) => {
        const d = mut(r.attachment_status.supporting_document_detail);
        const att = { ...r.attachment_status };
        if (d === undefined) delete att.supporting_document_detail;
        else att.supporting_document_detail = d;
        return { ...r, attachment_status: att };
      });
      await openProductNoDocs(h, "Synthetic Proprietary 10", 10);
      const errShown = await h.page.waitForSelector("#eapWsStatus .eap-error", { timeout: 6000 }).then(() => true).catch(() => false);
      check(errShown && !(await has(h, "#eapWsDocs [data-eap-doc]")) && !(await has(h, "#eapSupportFile")), `malformed detail (${name}) fails closed with a retry and no document control`);
      await back(h);
    }
  });
  // identity conflict (D2): applies true but system of medicine conflicts
  await withHarness({}, async (h) => {
    h.detailOverrides.set(10, (r) => ({ ...r, overall_status: "IDENTITY_CONFLICT", blockers: [{ category: "IDENTITY", code: "LICENSED_SYSTEM_OF_MEDICINE_CONFLICT" }, ...r.blockers] }));
    await openProduct(h, "Synthetic Proprietary 10", 10);
    check(/system of medicine conflict/i.test(await card(h)) && (await mutating(h)).length === 0 && !(await has(h, "#eapSupportFile")), "identity conflict blocks registration and replacement and says why");
    await h.page.click("#wf-tab-overview").catch(() => {});
    {
      const idRow = h.page.locator('#eapWsStatus .eap-lane[data-lane-key="licence"] .eap-chk[data-state="bad"]', { hasText: "Licence identity" });
      await idRow.locator(".eap-info-btn").click();
      check((await idRow.count()) === 1 && /Licensed system of medicine conflict/.test(await h.page.locator(".eap-info-pop").innerText()), "the identity conflict crosses Licence identity and its plain wording sits behind the info button");
      await h.page.keyboard.press("Escape");
    }
  });
  // history 0 / 20 / history-only
  await withHarness({}, async (h) => {
    await openProduct(h, "Synthetic Proprietary 10", 10);
    check(/No earlier versions/.test(await card(h)), "history empty is stated, not hidden");
    await back(h);
    h.detailOverrides.set(10, (r) => ({ ...r, attachment_status: { ...r.attachment_status, supporting_document_detail: F.supportDetail({ history: [F.supportHistory()] }) } }));
    await openProduct(h, "Synthetic Proprietary 10", 10);
    check(/older-study\.pdf/.test(await card(h)) && /data-eap-doc="register"|Upload and register/.test(await h.page.innerHTML('[data-testid="support-card"]')) && !(await has(h, '[data-eap-doc="verify"]')), "history-only: a first registration is possible, nothing in history can be checked");
    await back(h);
    h.detailOverrides.set(10, (r) => ({ ...r, attachment_status: { ...r.attachment_status, supporting_document_detail: F.supportDetail({ history: Array.from({ length: 20 }, (_, i) => F.supportHistory({ asset_id: 100 + i, original_file_name: `old-${i}.pdf` })) }) } }));
    await openProduct(h, "Synthetic Proprietary 10", 10);
    check((await h.page.locator('[data-testid="doc-history-list"] li').count()) === 20, "history of 20 is shown in server order");
  });
  // VERIFIED without provenance, and verified fields present while not VERIFIED
  await withHarness({}, async (h) => {
    h.supportState.set(10, "VERIFIED");
    Object.assign(h.docs.get(10).current, { verified_at: null, verified_by_user_id: null, verified_sha256: null, verified_size_bytes: null });
    await openProduct(h, "Synthetic Proprietary 10", 10);
    check(/evidence of who checked it/i.test(await card(h)), "VERIFIED with no provenance says the evidence is unavailable");
    await back(h);
    h.supportState.set(10, "REGISTERED_UNVERIFIED");
    Object.assign(h.docs.get(10).current, { verified_at: "2026-12-21T09:30:00+00:00", verified_by_user_id: F.OTHER_ACTOR, verified_sha256: F.DIGEST_A, verified_size_bytes: 22 });
    await openProduct(h, "Synthetic Proprietary 10", 10);
    check(/Not verified/.test(await card(h)) && !/by a colleague, 21 Dec/.test(await card(h)), "verified_* fields are not presented as trusted when the state is not VERIFIED");
  });
}
async function openProductNoDocs(h, search, id) {
  if (await h.page.locator("#eaNavSelBtn").isVisible()) {
    await h.page.click("#eaNavSelBtn");
    await h.page.click("#eaOpt-products");
  } else await h.page.click('#eaRailList [data-nav="products"]');
  await h.page.waitForSelector(".eap-table--products, .eap-cards");
  await h.page.fill("#eapSearch", search);
  await h.page.waitForSelector(`[data-open-product="${id}"]`);
  await h.page.click(`[data-open-product="${id}"]`);
}

/* ---- D4: poisoned legacy hint, verifier outcomes, replacement race, stale reads ---- */
async function d4Verify() {
  await withHarness({}, async (h) => {
    await h.page.evaluate(() => sessionStorage.setItem("eaushadhi.supportDocHint.v1.00000000-0000-4000-8000-000000000001.10", JSON.stringify({ productId: 10, userId: "00000000-0000-4000-8000-000000000001", assetId: 424242, fileName: "poison.pdf" })));
    await h.page.reload({ waitUntil: "load" });
    await h.page.waitForSelector("#programmeView .eap-view");
    h.supportState.set(10, "REGISTERED_UNVERIFIED");
    await openProduct(h, "Synthetic Proprietary 10", 10);
    await h.page.click('[data-eap-doc="verify"]');
    await h.page.click('[data-dlg-action="ok"]');
    await h.page.waitForFunction(() => /as verified/i.test(document.querySelector('#eapWsDocs [data-testid="doc-message"]')?.textContent || ""), null, { timeout: 8000 });
    const ev = h.calls.filter((c) => c.name === "edge.verify");
    check(ev.length === 1 && ev[0].args.asset_id !== 424242, "a poisoned legacy session hint is ignored", JSON.stringify(ev[0]?.args));
    check((await h.page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith("eaushadhi.supportDocHint")))).length === 0, "the legacy hint key is deleted, never read");
  });
  const outcomes = [
    ["403 forbidden", { status: 403, body: { ok: false, code: "FORBIDDEN" } }, /not allowed|permission|cannot/i, true],
    ["404 not current", { status: 404, body: { ok: false, code: "SUPPORT_DOCUMENT_NOT_CURRENT" } }, /changed|current|not found/i, true],
    ["409 object changed", { status: 409, body: { ok: false, code: "OBJECT_CHANGED" } }, /changed/i, true],
    ["422 not a pdf", { status: 422, body: { ok: false, code: "NOT_A_PDF" } }, /not a pdf/i, true],
    ["500 unknown", { status: 500, body: { ok: false, code: "INTERNAL" } }, /not known|unknown/i, false],
  ];
  for (const [name, out, re, none] of outcomes) {
    await withHarness({ handlers: { "edge.verify": () => out } }, async (h) => {
      h.supportState.set(10, "REGISTERED_UNVERIFIED");
      await openProduct(h, "Synthetic Proprietary 10", 10);
      await h.page.click('[data-eap-doc="verify"]');
      await h.page.click('[data-dlg-action="ok"]');
      await h.page.waitForFunction(() => document.querySelector('#eapWsDocs [data-testid="doc-message"]')?.textContent?.length > 3 && !/Checking the stored file/.test(document.querySelector('#eapWsDocs [data-testid="doc-message"]').textContent), null, { timeout: 8000 });
      const m = await msg(h);
      check(re.test(m) && !/as verified|Verified\./i.test(m.replace(/not .*verified/i, "")), `verifier ${name}: honest message, no success`, m);
      if (!none) check(!/nothing was recorded/i.test(m), `verifier ${name}: does not claim nothing was recorded`, m);
    });
  }
  // already checked (verified) is a fact about when, and is confirmed by the re-read
  await withHarness({ handlers: { "edge.verify": () => ({ status: 200, body: { ok: true, already_checked: true, integrity_status: "VERIFIED_BYTES" } }) } }, async (h) => {
    h.supportState.set(10, "REGISTERED_UNVERIFIED");
    await openProduct(h, "Synthetic Proprietary 10", 10);
    await h.page.click('[data-eap-doc="verify"]');
    await h.page.click('[data-dlg-action="ok"]');
    await h.page.waitForFunction(() => /does not confirm/i.test(document.querySelector('#eapWsDocs [data-testid="doc-message"]')?.textContent || ""), null, { timeout: 8000 });
    check(/Not verified/.test(await h.page.innerText('[data-testid="doc-identity"]')), "already_checked that the fresh read does not confirm is not shown as a success");
  });
  // replacement between the Edge success and the read: no success for the replaced asset
  await withHarness({}, async (h) => {
    h.supportState.set(10, "REGISTERED_UNVERIFIED");
    h.table["edge.verify"] = () => {
      const d = h.docs.get(10);
      h.docs.set(10, { state: "REGISTERED_UNVERIFIED", current: F.supportCurrent({ asset_id: 8800, original_file_name: "replacement.pdf" }), history: [F.supportHistory({ asset_id: d.current.asset_id })] });
      return { status: 200, body: { ok: true, integrity_status: "VERIFIED_BYTES" } };
    };
    await openProduct(h, "Synthetic Proprietary 10", 10);
    await h.page.click('[data-eap-doc="verify"]');
    await h.page.click('[data-dlg-action="ok"]');
    await h.page.waitForFunction(() => /replaced by document 8800/i.test(document.querySelector('#eapWsDocs [data-testid="doc-message"]')?.textContent || ""), null, { timeout: 8000 });
    check(/Not verified/.test(await h.page.innerText('[data-testid="doc-identity"]')), "a replacement racing the check gets no success for the new current file");
  });
  // the confirmation outliving the document: nothing is sent
  await withHarness({}, async (h) => {
    h.supportState.set(10, "REGISTERED_UNVERIFIED");
    await openProduct(h, "Synthetic Proprietary 10", 10);
    await h.page.click('[data-eap-doc="verify"]');
    await h.page.waitForSelector(".eap-dialog");
    // another editor replaces the document and this page re-reads it while the dialog is open
    const d = h.docs.get(10);
    h.docs.set(10, { state: "REGISTERED_UNVERIFIED", current: F.supportCurrent({ asset_id: 9100, original_file_name: "other-editor.pdf" }), history: [F.supportHistory({ asset_id: d.current.asset_id })] });
    await h.page.click('[data-dlg-action="ok"]');
    await sleep(800);
    const sent = h.calls.filter((c) => c.name === "edge.verify");
    check(sent.length <= 1 && (sent.length === 0 || sent[0].args.asset_id === d.current.asset_id), "a confirmation never verifies a different document than the one it named");
  });
  // the replacement is ALREADY VISIBLE on the page when the confirmation is given: not one request may be sent
  await withHarness({}, async (h) => {
    h.supportState.set(10, "REGISTERED_UNVERIFIED");
    await openProduct(h, "Synthetic Proprietary 10", 10);
    await h.page.click('[data-eap-doc="verify"]');
    await h.page.waitForSelector(".eap-dialog");
    const d = h.docs.get(10);
    h.docs.set(10, { state: "REGISTERED_UNVERIFIED", current: F.supportCurrent({ asset_id: 9100, original_file_name: "other-editor.pdf" }), history: [F.supportHistory({ asset_id: d.current.asset_id })] });
    await refreshWorkspace(h);
    await h.page.waitForFunction(() => /other-editor\.pdf/.test(document.querySelector('[data-testid="doc-identity"]')?.textContent || ""), null, { timeout: 8000 });
    await h.page.click('[data-dlg-action="ok"]');
    await h.page.waitForFunction(() => /changed while the confirmation was open/i.test(document.querySelector('#eapWsDocs [data-testid="doc-message"]')?.textContent || ""), null, { timeout: 8000 });
    check(h.calls.filter((c) => c.name === "edge.verify").length === 0, "a replacement that is already visible: zero byte-check requests are sent");
  });
  // product switch during the dialog: the late confirmation belongs to nothing and sends nothing
  await withHarness({}, async (h) => {
    h.supportState.set(10, "REGISTERED_UNVERIFIED");
    await openProduct(h, "Synthetic Proprietary 10", 10);
    await h.page.click('[data-eap-doc="verify"]');
    await h.page.waitForSelector(".eap-dialog");
    await h.page.keyboard.press("Escape");
    await sleep(300);
    check(!h.calls.some((c) => c.name === "edge.verify"), "cancelling the confirmation (Escape) sends nothing");
    check(await h.page.evaluate(() => document.activeElement?.dataset?.eapDoc === "verify"), "focus returns to the control that opened the dialog");
  });
  // stale read after registration: document actions switch off until refreshed
  await withHarness({}, async (h) => {
    await openProduct(h, "Synthetic Proprietary 10", 10);
    await choose(h);
    const realRead = h.table[READ];
    let n = 0;
    h.table[READ] = (a) => { n += 1; if (n >= 1 && h.calls.some((c) => c.name === REG)) throw new Error("network down"); return realRead(a); };
    await h.page.click('[data-eap-doc="register"]');
    await h.page.waitForFunction(() => /could not confirm|accepted/i.test(document.querySelector('#eapWsDocs [data-testid="doc-message"]')?.textContent || ""), null, { timeout: 8000 });
    check(/not up to date|NOT refreshed|latest read failed/i.test(await h.page.innerText("#eapWsStatus")), "a failed re-read is shown as not refreshed");
    check((await mutating(h)).every((x) => x.endsWith(":disabled")), "no document action is enabled while the read is stale");
    h.table[READ] = realRead;
  });
}

/* ---- D5: ambiguous registration: freeze, reconcile, exact replay, competing result ---- */
async function d5Ambiguous() {
  // recorded but the answer was lost: the server read shows the file, no replay
  await withHarness({}, async (h) => {
    const real = h.table[REG];
    h.table[REG] = (args) => { real(args); throw new Error("fetch failed"); };
    await openProduct(h, "Synthetic Proprietary 10", 10);
    await choose(h);
    await h.page.click('[data-eap-doc="register"]');
    await h.page.waitForSelector('[data-testid="doc-attempt"]', { timeout: 8000 });
    await h.page.waitForFunction(() => /exact file/i.test(document.querySelector('[data-testid="doc-attempt"]')?.textContent || ""), null, { timeout: 8000 });
    check(/registered but not verified/i.test(await h.page.innerText('[data-testid="doc-attempt"]')), "recorded-but-lost: the server evidence is explained without claiming verification");
    check(await h.page.evaluate(() => document.querySelector('[data-eap-doc="replay"]').disabled), "no replay is offered once the file is observed");
    check(rpc(h, REG).length === 1, "exactly one registration request was sent");
  });
  // not recorded: exact replay, same key, same expected id, no re-upload
  await withHarness({}, async (h) => {
    h.supportState.set(10, "REGISTERED_UNVERIFIED");
    const cur = h.docs.get(10).current.asset_id;
    const real = h.table[REG];
    let n = 0;
    h.table[REG] = (args) => { n += 1; if (n === 1) throw new Error("fetch failed"); return real(args); };
    await openProduct(h, "Synthetic Proprietary 10", 10);
    await choose(h, "Replacement study after reformulation");
    await h.page.click('[data-eap-doc="register"]');
    await h.page.waitForFunction(() => !document.querySelector('[data-eap-doc="replay"]')?.disabled, null, { timeout: 8000 });
    check(await h.page.evaluate(() => document.getElementById("eapSupportReason").disabled && document.getElementById("eapSupportFile").disabled), "the frozen request cannot be edited");
    await h.page.click('[data-eap-doc="replay"]');
    await h.page.waitForFunction(() => /as the current document/i.test(document.querySelector('#eapWsDocs [data-testid="doc-message"]')?.textContent || ""), null, { timeout: 8000 });
    const regs = rpc(h, REG);
    check(regs.length === 2 && JSON.stringify(regs[0].args) === JSON.stringify(regs[1].args) && regs[1].args.p_expected_current_asset_id === cur, "replay is byte-identical: same key, payload and expected current id");
    check(h.calls.filter((c) => c.name === "storage.upload").length === 1, "no blind re-upload");
  });
  // competing result: another editor replaced the document meanwhile; no replay
  await withHarness({}, async (h) => {
    h.supportState.set(10, "REGISTERED_UNVERIFIED");
    const real = h.table[REG];
    h.table[REG] = () => {
      const d = h.docs.get(10);
      h.docs.set(10, { state: "REGISTERED_UNVERIFIED", current: F.supportCurrent({ asset_id: 9300, original_file_name: "competitor.pdf" }), history: [F.supportHistory({ asset_id: d.current.asset_id })] });
      throw new Error("fetch failed");
    };
    void real;
    await openProduct(h, "Synthetic Proprietary 10", 10);
    await choose(h, "Replacement study after reformulation");
    await h.page.click('[data-eap-doc="register"]');
    await h.page.waitForFunction(() => /different document is now current/i.test(document.querySelector('[data-testid="doc-attempt"]')?.textContent || ""), null, { timeout: 8000 });
    check(await h.page.evaluate(() => document.querySelector('[data-eap-doc="replay"]').disabled) && rpc(h, REG).length === 1, "a competing current document stops the replay");
    await h.page.click('[data-eap-doc="close-attempt"]');
    check(!(await has(h, '[data-testid="doc-attempt"]')), "the closed request is gone and nothing further is sent");
  });
  // reload loses the transient context: the page reads the server and never restores an old key
  await withHarness({}, async (h) => {
    const real = h.table[REG];
    h.table[REG] = (args) => { real(args); throw new Error("fetch failed"); };
    await openProduct(h, "Synthetic Proprietary 10", 10);
    await choose(h);
    await h.page.click('[data-eap-doc="register"]');
    await h.page.waitForSelector('[data-testid="doc-attempt"]', { timeout: 8000 });
    await h.page.reload({ waitUntil: "load" });
    await h.page.waitForSelector("#programmeView .eap-view");
    await openProduct(h, "Synthetic Proprietary 10", 10);
    check(!(await has(h, '[data-testid="doc-attempt"]')) && /shelf-life-study\.pdf/.test(await h.page.innerText('[data-testid="doc-identity"]')), "after a reload the server read shows the file and no old attempt is restored");
  });
}

/* ---- D6: visual acceptance of the document card ---- */
const MATRIX = [[1440, 900], [1366, 768], [1152, 720], [1093, 614], [768, 1024], [683, 768], [600, 768], [390, 844], [360, 800], [320, 640]];
async function d6Visual() {
  for (const [w, hh] of MATRIX) {
    await withHarness({ viewport: { width: w, height: hh } }, async (h) => {
      h.supportState.set(10, "VERIFIED");
      Object.assign(h.docs.get(10).current, { original_file_name: LONG, claimed_sha256: "f".repeat(64), verified_sha256: "f".repeat(64), asset_id: 7301 });
      h.docs.get(10).history = Array.from({ length: 20 }, (_, i) => F.supportHistory({ asset_id: 100 + i, original_file_name: `${"long-name-".repeat(8)}${i}.pdf` }));
      await openProduct(h, "Synthetic Proprietary 10", 10);
      const m = await h.page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
      check(m.sw <= m.cw + 1, `${w}x${hh}: no page-level horizontal scroll`, JSON.stringify(m));
      const clipped = await h.page.evaluate(() => [...document.querySelectorAll('[data-testid="support-card"] *')].filter((el) => el.getBoundingClientRect().right > document.documentElement.clientWidth + 1).map((el) => el.tagName + "." + el.className).slice(0, 3));
      check(clipped.length === 0, `${w}x${hh}: nothing in the document card is clipped off-screen`, clipped.join(","));
      await shot(h.page, `support-verified-${w}x${hh}`, `${w}x${hh}`);
      await scrolledShot(h.page, '[data-testid="doc-history"]', `support-history-${w}x${hh}`, `${w}x${hh}`);
    });
  }
  await withHarness({ viewport: { width: 390, height: 844 }, reducedMotion: true }, async (h) => {
    h.supportState.set(10, "REGISTERED_UNVERIFIED");
    await openProduct(h, "Synthetic Proprietary 10", 10);
    await h.page.focus('[data-eap-doc="verify"]');
    await h.page.keyboard.press("Enter");
    await h.page.waitForSelector(".eap-dialog");
    const trapped = await h.page.evaluate(() => document.querySelector(".eap-dialog").contains(document.activeElement));
    check(trapped, "keyboard: focus moves into the confirmation dialog");
    await shot(h.page, "support-confirm-390x844", "390x844");
    await h.page.keyboard.press("Escape");
    check(await h.page.evaluate(() => document.activeElement?.dataset?.eapDoc === "verify"), "keyboard: Escape restores focus to the byte-check control (reduced motion)");
  });
  await withHarness({ viewport: { width: 1440, height: 900 } }, async (h) => {
    h.detailOverrides.set(10, (r) => ({ ...r, attachment_status: { ...r.attachment_status, supporting_document_detail: F.supportDetail({ applies: null, available: false, unavailable_reason: "CLASSIFICATION_UNCONFIRMED" }) } }));
    await openProduct(h, "Synthetic Proprietary 10", 10);
    await shot(h.page, "support-unavailable-1440x900", "1440x900");
  });
  await withHarness({ viewport: { width: 1440, height: 900 } }, async (h) => {
    await openProduct(h, "Synthetic Proprietary 10", 10);
    await shot(h.page, "support-first-registration-1440x900", "1440x900");
    await scrolledShot(h.page, "#eapSupportFile", "support-first-registration-actions-1440x900", "1440x900");
  });
}

/* ---- D7: review corrections: replay eligibility, contradictory metadata, honest success wording, session and lock ownership ---- */
const ALL_REG = (h) => rpc(h, REG).length;
const docMsg = (h) => h.page.innerText('#eapWsDocs [data-testid="doc-message"]').catch(() => "");
async function forceReplay(h) {
  await h.page.evaluate(() => { const b = document.querySelector('[data-eap-doc="replay"]'); if (b) { b.disabled = false; b.click(); } });
}
async function d7Corrections() {
  // replay is judged again after a refresh that shows a competing document, and again after a failed read
  await withHarness({}, async (h) => {
    h.supportState.set(10, "REGISTERED_UNVERIFIED");
    const cur = h.docs.get(10).current.asset_id;
    const real = h.table[REG];
    let n = 0;
    h.table[REG] = (args) => { n += 1; if (n === 1) throw new Error("fetch failed"); return real(args); };
    await openProduct(h, "Synthetic Proprietary 10", 10);
    await choose(h, "Replacement study after reformulation");
    await h.page.click('[data-eap-doc="register"]');
    await h.page.waitForFunction(() => !document.querySelector('[data-eap-doc="replay"]')?.disabled, null, { timeout: 8000 });
    // another editor replaces the document; the page re-reads: the stored verdict must not survive
    const d = h.docs.get(10);
    h.docs.set(10, { state: "REGISTERED_UNVERIFIED", current: F.supportCurrent({ asset_id: 9300, original_file_name: "competitor.pdf" }), history: [F.supportHistory({ asset_id: d.current.asset_id })] });
    await refreshWorkspace(h);
    await h.page.waitForFunction(() => document.querySelector('[data-eap-doc="replay"]')?.disabled === true, null, { timeout: 8000 });
    check(true, "a refresh that shows a competing document switches the replay off");
    await forceReplay(h);
    await sleep(600);
    check(ALL_REG(h) === 1 && h.calls.filter((c) => c.name === "storage.upload").length === 1, "a forced replay after a competing refresh sends no request and no upload");
    check(/no longer the one this request was prepared for/i.test(await docMsg(h)), "the refusal says why");
    // the competitor disappears again (the other editor's change is reverted): replay becomes possible again, exactly the same request
    h.docs.set(10, { state: "REGISTERED_UNVERIFIED", current: F.supportCurrent({ asset_id: cur, original_file_name: d.current.original_file_name }), history: [] });
    await refreshWorkspace(h);
    await h.page.waitForFunction(() => document.querySelector('[data-eap-doc="replay"]')?.disabled === false, null, { timeout: 8000 });
    // a failed read: nothing may be replayed on it
    const readReal = h.table[READ];
    h.table[READ] = () => { throw new Error("network down"); };
    await refreshWorkspace(h);
    await h.page.waitForFunction(() => document.querySelector('[data-eap-doc="replay"]')?.disabled === true, null, { timeout: 8000 });
    await forceReplay(h);
    await sleep(500);
    check(ALL_REG(h) === 1, "a failed read switches the replay off and a forced replay sends nothing");
    h.table[READ] = readReal;
    await refreshWorkspace(h);
    await h.page.waitForFunction(() => document.querySelector('[data-eap-doc="replay"]')?.disabled === false, null, { timeout: 8000 });
    await h.page.click('[data-eap-doc="replay"]');
    await h.page.waitForFunction(() => /as the current document|current document/i.test(document.querySelector('#eapWsDocs [data-testid="doc-message"]')?.textContent || ""), null, { timeout: 8000 });
    const regs = rpc(h, REG);
    check(regs.length === 2 && JSON.stringify(regs[0].args) === JSON.stringify(regs[1].args) && regs[1].args.p_expected_current_asset_id === cur, "after a clean read the replay is exactly the same payload, key and expected current id", JSON.stringify(regs.map((r) => r.args.p_expected_current_asset_id)));
    check(h.calls.filter((c) => c.name === "storage.upload").length === 1, "no upload was repeated");
  });
  // partial or mismatching verification metadata: no evidence, no action; the authoritative state stays
  for (const [name, over] of [["partial (no verifier)", { verified_by_user_id: null }], ["partial (no time)", { verified_at: null }], ["digest differs from the registered digest", { verified_sha256: "b".repeat(64) }], ["size differs from the registered size", { verified_size_bytes: 999 }]]) {
    await withHarness({}, async (h) => {
      h.supportState.set(10, "VERIFIED");
      Object.assign(h.docs.get(10).current, { claimed_sha256: "a".repeat(64), file_size_bytes: 22, verified_at: "2026-12-21T09:30:00+00:00", verified_by_user_id: F.OTHER_ACTOR, verified_sha256: "a".repeat(64), verified_size_bytes: 22, ...over });
      await openProduct(h, "Synthetic Proprietary 10", 10);
      const t = await card(h);
      check(/do not agree with the status/i.test(t) && (await mutating(h)).length === 0 && !(await has(h, "#eapSupportFile")), `contradictory metadata (${name}): no document control`);
      check(!/Verified by|checked size/i.test(t) && !(await has(h, '[data-testid="doc-name"]')), `contradictory metadata (${name}): no evidence is shown`);
      check((await h.page.innerText("#eapHeaderStatus")).trim().length > 0, `contradictory metadata (${name}): the product status from the server is still shown`);
      check(rpc(h, REG).length === 0 && !h.calls.some((c) => c.name === "edge.verify"), `contradictory metadata (${name}): nothing is sent`);
    });
  }
  // a registration whose re-read shows different metadata gets no success wording
  await withHarness({}, async (h) => {
    const real = h.table[REG];
    h.table[REG] = (args) => { const out = real(args); Object.assign(h.docs.get(10).current, { file_size_bytes: 1 }); return out; };
    await openProduct(h, "Synthetic Proprietary 10", 10);
    await choose(h);
    await h.page.click('[data-eap-doc="register"]');
    await h.page.waitForFunction(() => /different file name, size or fingerprint/i.test(document.querySelector('#eapWsDocs [data-testid="doc-message"]')?.textContent || ""), null, { timeout: 8000 });
    check(!/does not count as verified/i.test(await docMsg(h)), "mismatching metadata after registration: warning, not the success sentence");
  });
  // the registration wording follows the canonical state, not an assumption
  await withHarness({}, async (h) => {
    const real = h.table[REG];
    h.table[REG] = (args) => { const out = real(args); h.supportState.set(10, "OBJECT_MISSING"); return out; };
    await openProduct(h, "Synthetic Proprietary 10", 10);
    await choose(h);
    await h.page.click('[data-eap-doc="register"]');
    await h.page.waitForFunction(() => /Its status is/i.test(document.querySelector('#eapWsDocs [data-testid="doc-message"]')?.textContent || ""), null, { timeout: 8000 });
    const m = await docMsg(h);
    check(!/does not count as verified/i.test(m) && /Its status is/.test(m), "registration wording states the actual canonical state (not unconditional 'unverified')", m.slice(0, 200));
  });
  // verification success needs matching, attributable evidence; without it there is no success for this request
  await withHarness({ handlers: { "edge.verify": () => ({ status: 200, body: { ok: true, integrity_status: "VERIFIED_BYTES" } }) } }, async (h) => {
    h.supportState.set(10, "REGISTERED_UNVERIFIED");
    await openProduct(h, "Synthetic Proprietary 10", 10);
    h.table["edge.verify"] = () => { h.supportState.set(10, "VERIFIED"); Object.assign(h.docs.get(10).current, { verified_at: null, verified_by_user_id: null, verified_sha256: null, verified_size_bytes: null }); return { status: 200, body: { ok: true, integrity_status: "VERIFIED_BYTES" } }; };
    await h.page.click('[data-eap-doc="verify"]');
    await h.page.click('[data-dlg-action="ok"]');
    await h.page.waitForFunction(() => /cannot confirm that this request produced it/i.test(document.querySelector('#eapWsDocs [data-testid="doc-message"]')?.textContent || ""), null, { timeout: 8000 });
    check(/Verified \(server status\)/.test(await h.page.innerText('[data-testid="doc-identity"]')), "unavailable evidence: the authoritative status is retained, as the server gave it");
    check(!/as verified, with the check recorded by/i.test(await docMsg(h)), "unavailable evidence: no success statement for this request");
    check(await h.page.evaluate(() => document.querySelector('#eapWsDocs [data-testid="doc-message"]')?.className.includes("success") === false), "unavailable evidence: the message is not styled as success");
  });
}

/* ---- D8: sign-in and lock ownership ---- */
async function d8Ownership() {
  const gateSession = (h) => h.page.evaluate(() => { window.__getSessionHook = () => new Promise((r) => { window.__releaseSession = r; }); });
  const releaseSession = (h) => h.page.evaluate(() => { const r = window.__releaseSession; window.__getSessionHook = null; r && r(); });
  const startVerify = async (h) => {
    await h.page.click('[data-eap-doc="verify"]');
    await h.page.waitForSelector(".eap-dialog");
    await gateSession(h);
    await h.page.click('[data-dlg-action="ok"]');
    await h.page.waitForFunction(() => typeof window.__releaseSession === "function", null, { timeout: 8000 });
  };
  // the account changes while the token is being retrieved: the other user's token is never used, nothing is sent
  await withHarness({}, async (h) => {
    h.supportState.set(10, "REGISTERED_UNVERIFIED");
    await openProduct(h, "Synthetic Proprietary 10", 10);
    await startVerify(h);
    await h.page.evaluate((other) => { window.__sessionUser = other; }, F.OTHER_ACTOR);
    await releaseSession(h);
    await sleep(700);
    check(h.calls.filter((c) => c.name === "edge.verify").length === 0, "account switch during token retrieval: the other user's token is not used and no request is sent");
    check(!/Document verified|as verified/i.test(await docMsg(h)), "account switch during token retrieval: no result is announced as a byte check");
  });
  // the page session ends while the token is being retrieved (same token user): the request is refused after the lookup
  await withHarness({}, async (h) => {
    h.supportState.set(10, "REGISTERED_UNVERIFIED");
    await openProduct(h, "Synthetic Proprietary 10", 10);
    await startVerify(h);
    await h.page.evaluate(() => (window.__authCbs || []).forEach((cb) => cb("SIGNED_OUT")));
    await releaseSession(h);
    await sleep(700);
    check(h.calls.filter((c) => c.name === "edge.verify").length === 0, "sign-out during token retrieval: the request is refused after the lookup and nothing is sent");
  });
  // an old completion while a new operation is active: no stale unlock, no stale message, no extra request
  await withHarness({}, async (h) => {
    h.supportState.set(10, "REGISTERED_UNVERIFIED");
    let releaseA;
    const gateA = new Promise((r) => { releaseA = r; });
    let calls = 0;
    h.table["edge.verify"] = async (sent) => {
      calls += 1;
      if (calls === 1) { await gateA; return { status: 200, body: { ok: true, integrity_status: "VERIFIED_BYTES" } }; }
      await new Promise((r) => setTimeout(r, 1500));
      h.supportState.set(sent.product_id, "VERIFIED");
      Object.assign(h.docs.get(sent.product_id).current, { verified_at: "2026-12-22T05:30:00+00:00", verified_by_user_id: F.ACTOR, verified_sha256: h.docs.get(sent.product_id).current.claimed_sha256, verified_size_bytes: h.docs.get(sent.product_id).current.file_size_bytes });
      return { status: 200, body: { ok: true, integrity_status: "VERIFIED_BYTES" } };
    };
    await openProduct(h, "Synthetic Proprietary 10", 10);
    await h.page.click('[data-eap-doc="verify"]');
    await h.page.click('[data-dlg-action="ok"]');
    await h.page.waitForFunction(() => document.querySelector('[data-eap-doc="verify"]')?.disabled === true || /Checking/i.test(document.querySelector('#eapWsDocs')?.textContent || ""), null, { timeout: 8000 });
    // sign-out (a new session generation) and the same product opened again by the new session
    await h.page.evaluate(() => (window.__authCbs || []).forEach((cb) => cb("SIGNED_OUT")));
    await sleep(300);
    await back(h);
    await openProduct(h, "Synthetic Proprietary 10", 10);
    await h.page.click('[data-eap-doc="verify"]');
    await h.page.click('[data-dlg-action="ok"]');
    await h.page.waitForFunction(() => document.querySelector('[data-eap-doc="verify"]')?.disabled === true, null, { timeout: 8000 });
    releaseA(); // the OLD request completes while the NEW one is active
    await sleep(500);
    check(await h.page.evaluate(() => document.querySelector('[data-eap-doc="verify"]')?.disabled === true), "the old completion does not unlock the new operation");
    check(!/Document verified/i.test(await docMsg(h)), "the old completion paints no message into the new session");
    await h.page.evaluate(() => { const b = document.querySelector('[data-eap-doc="verify"]'); if (b) { b.disabled = false; b.click(); } });
    await sleep(400);
    check(!(await has(h, ".eap-dialog")) && calls === 2, "while the new operation runs, a second byte check cannot be started", String(calls));
    await h.page.waitForFunction(() => /as verified/i.test(document.querySelector('#eapWsDocs [data-testid="doc-message"]')?.textContent || ""), null, { timeout: 8000 });
    check(true, "the new operation completes normally");
  });
}

/* ---- D9: narrow viewports: real scrolled screenshots, keyboard and touch reachability, no page overflow ---- */
async function d9Narrow() {
  for (const [w, hh] of [[390, 844], [320, 640]]) {
    const vp = `${w}x${hh}`;
    await withHarness({ viewport: { width: w, height: hh }, hasTouch: true }, async (h) => {
      h.supportState.set(10, "REGISTERED_UNVERIFIED");
      Object.assign(h.docs.get(10).current, { original_file_name: LONG, asset_id: 7301 });
      h.docs.get(10).history = Array.from({ length: 20 }, (_, i) => F.supportHistory({ asset_id: 100 + i, original_file_name: `${"long-name-".repeat(6)}${i}.pdf` }));
      await openProduct(h, "Synthetic Proprietary 10", 10);
      const overflow = () => h.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      check((await overflow()) <= 1, `${vp}: no page overflow on opening`);
      await scrolledShot(h.page, '[data-testid="support-card"]', `support-card-top-${vp}`, vp);
      await scrolledShot(h.page, '[data-eap-doc="verify"]', `support-actions-${vp}`, vp);
      await scrolledShot(h.page, '[data-testid="doc-history"]', `support-history-scrolled-${vp}`, vp);
      check((await overflow()) <= 1, `${vp}: no page overflow after scrolling to the actions and the history`);
      // every document action is fully inside the viewport width once scrolled to, and is large enough to touch
      const boxes = await h.page.evaluate(() => [...document.querySelectorAll('#eapWsDocs [data-eap-doc], #eapSupportFile, #eapSupportReason')].map((el) => { el.scrollIntoView({ block: "center" }); const r = el.getBoundingClientRect(); return { id: el.dataset.eapDoc || el.id, left: Math.round(r.left), right: Math.round(r.right), w: Math.round(r.width), h: Math.round(r.height), vw: document.documentElement.clientWidth }; }));
      check(boxes.length >= 2 && boxes.every((b) => b.left >= 0 && b.right <= b.vw + 1), `${vp}: document actions sit inside the viewport width`, JSON.stringify(boxes));
      check(boxes.filter((b) => b.id !== "eapSupportFile" && b.id !== "eapSupportReason").every((b) => b.h >= 36), `${vp}: document buttons are at least 36px tall`, JSON.stringify(boxes));
      // keyboard: the byte-check control is reachable by Tab from the document card
      await h.page.evaluate(() => { document.querySelector('[data-testid="support-card"]').scrollIntoView(); document.querySelector('[data-testid="support-card"]').setAttribute("tabindex", "-1"); document.querySelector('[data-testid="support-card"]').focus(); });
      let reached = false;
      for (let i = 0; i < 30 && !reached; i += 1) {
        await h.page.keyboard.press("Tab");
        reached = await h.page.evaluate(() => document.activeElement?.dataset?.eapDoc === "verify");
      }
      check(reached, `${vp}: the byte-check control is reachable by keyboard from the document card`);
      // touch: tap opens the confirmation, the modal buttons are inside the viewport and tappable, Escape/Cancel restores focus
      await h.page.tap('[data-eap-doc="verify"]');
      await h.page.waitForSelector(".eap-dialog");
      const dlg = await h.page.evaluate(() => { const d = document.querySelector(".eap-dialog"); const r = d.getBoundingClientRect(); const btns = [...d.querySelectorAll("button")].map((b) => { const q = b.getBoundingClientRect(); return { t: b.textContent.trim(), top: Math.round(q.top), bottom: Math.round(q.bottom), left: Math.round(q.left), right: Math.round(q.right) }; }); return { l: r.left, r: r.right, t: r.top, b: r.bottom, vw: innerWidth, vh: innerHeight, btns }; });
      check(dlg.l >= 0 && dlg.r <= dlg.vw + 1 && dlg.b <= dlg.vh + 1 && dlg.btns.every((b) => b.left >= 0 && b.right <= dlg.vw + 1 && b.bottom <= dlg.vh + 1), `${vp}: the confirmation fits the viewport with its buttons reachable`, JSON.stringify(dlg));
      check((await overflow()) <= 1, `${vp}: no page overflow with the confirmation open`);
      await shot(h.page, `support-confirm-${vp}`, vp);
      await h.page.tap('[data-dlg-action="cancel"], .eap-dialog button:not([data-dlg-action="ok"])');
      await sleep(200);
      check(!(await has(h, ".eap-dialog")) && !h.calls.some((c) => c.name === "edge.verify"), `${vp}: cancelling by touch sends nothing`);
    });
  }
}

const steps = [d1FreshSession, d2Registration, d3Unavailable, d4Verify, d5Ambiguous, d6Visual, d7Corrections, d8Ownership, d9Narrow];
for (const step of steps) {
  try {
    await step();
  } catch (err) {
    failures.push(`${step.name} threw: ${String(err.message).split("\n")[0]}`);
    console.error("FAIL", step.name, String(err.stack).split("\n").slice(0, 6).join(" | "));
  }
}
if (SHOTS) writeFileSync(join(SHOTS, "support-document-evidence.json"), JSON.stringify({ shots: shotLog }, null, 2));
console.log(`eaushadhi-client-support-document-browser-smoke: ${passed} checks passed, ${failures.length} failed`);
for (const f of failures) console.log(" -", f);
process.exit(failures.length ? 1 : 0);
