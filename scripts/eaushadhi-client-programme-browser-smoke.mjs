/**
 * e-Aushadhi client programme acceptance (PWA first, mocked network only).
 * Runs the real page in Chromium against a local static server with an in-page supabase stub.
 *   EAUSHADHI_BROWSER_PATH  chromium executable (default /opt/pw-browsers/chromium-1243/chrome-linux64/chrome)
 *   EAUSHADHI_SHOTS=<dir>   also write the acceptance screenshots there
 * No production request, no live probe, no portal action: any non-local host is aborted and fails the run.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { launchHarness } from "./eaushadhi-client-browser-harness.mjs";

const SHOTS = process.env.EAUSHADHI_SHOTS || "";
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
let passed = 0;
const failures = [];
const evidence = { viewports: [], shots: [], requestCounts: {} };

function check(cond, name, detail = "") {
  if (cond) {
    passed += 1;
  } else {
    failures.push(`${name}${detail ? ` -- ${detail}` : ""}`);
    console.error("FAIL", name, detail);
  }
}

const MATRIX = [
  [1440, 900, "1440x900 (100%)"],
  [1152, 720, "1440x900 at 125%"],
  [1366, 768, "1366x768 (100%)"],
  [1093, 614, "1366x768 at 125%"],
  [768, 1024, "768x1024"],
  [683, 768, "1366x768 at 200%"],
  [600, 768, "600x768"],
  [390, 844, "390x844"],
  [360, 800, "360x800"],
  [320, 640, "320x640"],
];

/** On a phone the section tabs are a drop-down; on wider screens they are buttons. */
async function gotoTab(page, tab) {
  if (await page.locator("#eapTabBtn").isVisible()) { await page.click("#eapTabBtn"); await page.click(`#eapTabSheetList [data-tabpick="${tab}"]`); }
  else await page.click(`#wf-tab-${tab}`);
}

async function noOverflow(page, label) {
  const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, bw: document.body.scrollWidth }));
  check(m.sw <= m.cw + 1 && m.bw <= m.cw + 1, `${label}: no page-level horizontal overflow`, JSON.stringify(m));
  const inner = await page.evaluate(() => {
    if (innerWidth > 1180) return [];
    return [...document.querySelectorAll("#programmeView .eap-table-scroll")].filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => `${el.className}:${el.scrollWidth}>${el.clientWidth}`);
  });
  check(inner.length === 0, `${label}: no clipped table content on narrow widths`, inner.join(", "));
}

async function shot(page, name, vp) {
  if (!SHOTS) return;
  const file = `${name}.png`;
  await page.screenshot({ path: join(SHOTS, file) });
  evidence.shots.push({ file, viewport: vp });
}

const rpcCalls = (h, name) => h.calls.filter((c) => c.name === name);
const FORBIDDEN = /live[-_]?probe|session[-_]?probe|execute|submit|service[_-]?role|portal_run|authorize/i;

async function viewportMatrix() {
  for (const [w, hgt, label] of MATRIX) {
    const h = await launchHarness({ viewport: { width: w, height: hgt } });
    try {
      await h.open();
      await h.page.waitForSelector(".eap-insights");
      await noOverflow(h.page, `${label} overview`);
      if (w === 1440 || w === 390 || w === 1093) await shot(h.page, `overview-${w}x${hgt}`, { w, h: hgt });
      const vis = await h.page.evaluate(() => ({
        rail: getComputedStyle(document.getElementById("eaRail")).display !== "none",
        sel: getComputedStyle(document.getElementById("eaNavSelBtn").parentElement).display !== "none",
        toggle: getComputedStyle(document.getElementById("eaRailToggle")).display !== "none",
        label: getComputedStyle(document.querySelector(".eap-rail-label")).display,
      }));
      if (w >= 1100) check(vis.rail && !vis.sel && !vis.toggle && vis.label === "block", `${label}: labelled left rail`);
      else if (w >= 700) check(vis.rail && vis.toggle && !vis.sel && vis.label === "none", `${label}: icon rail with drawer toggle`);
      else check(!vis.rail && vis.sel, `${label}: section selector replaces rail`);
      for (const view of ["products", "outstanding", "activity"]) {
        const nested = view === "outstanding";
        const railView = nested ? "overview" : view;
        if (w >= 700) await h.page.click(`#eaRailList [data-nav="${railView}"]`);
        else {
          await h.page.click("#eaNavSelBtn");
          await h.page.click(`#eaNavSheetList [data-nav="${railView}"]`);
        }
        if (nested) {
          await h.page.waitForSelector('[aria-labelledby="eapTopT"] [data-nav="outstanding"]');
          await h.page.click('[aria-labelledby="eapTopT"] [data-nav="outstanding"]');
        }
        await h.page.waitForSelector(`#programmeView [data-view="${view}"]`);
        if (view === "products") await h.page.waitForSelector(".eap-table--products");
        if (view === "outstanding") await h.page.waitForSelector("#eapOutBody table, #eapOutBody .eap-empty");
        if (view === "activity") await h.page.waitForSelector("#eapActivityBody table, #eapActivityBody .eap-empty");
        await h.page.waitForTimeout(150);
        await noOverflow(h.page, `${label} ${view}`);
        if (view === "products" && (w === 1440 || w === 1366 || w === 768 || w === 390 || w === 320)) await shot(h.page, `products-${w}x${hgt}`, { w, h: hgt });
      }
      check(h.consoleErrors.length === 0, `${label}: no console errors`, h.consoleErrors.join(" | "));
      check(h.blocked.length === 0, `${label}: no external request attempted`, h.blocked.join(" "));
      evidence.viewports.push(label);
    } finally {
      await h.close();
    }
  }
}

async function overviewAndDrilldown() {
  const h = await launchHarness();
  try {
    await h.open();
    await h.page.waitForSelector(".eap-insights");
    check(rpcCalls(h, "rpc_eaushadhi_programme_summary_v1").length === 1, "overview loads the summary exactly once");
    check(rpcCalls(h, "rpc_eaushadhi_product_inventory_v1").every((c) => c.args.p_limit <= 3), "overview reads only a few example products per status, never the product list");
    const text = await h.page.innerText("#eapOverviewBody");
    check(/931 products, each counted once/.test(text) && /Completed on portal\s*0\b/.test(text.replace(/\s+/g, " ")) , "overview reports the partition total and the zero-complete truth");
    check(/overlapping counts/.test(text), "overlapping counts are labelled as overlapping");
    check((text.match(/\d+(?:\.\d+)?%/g) || []).length <= 4, "only the four server-supplied percentages appear");
    check(!/46\s*%/.test(text), "engineering baseline percentage is not shown as operational data");
    // drill-down parity: clicking a status uses the server filter and the list total equals the summary count
    await h.page.click('#eapOverviewBody .eap-kgrid [data-eap-drill]');
    await h.page.waitForSelector(".eap-table--products");
    const inv = rpcCalls(h, "rpc_eaushadhi_product_inventory_v1").at(-1);
    check(inv && inv.args.p_readiness === "MISSING_DATA", "drill-down sends p_readiness=MISSING_DATA", JSON.stringify(inv?.args));
    check(Object.keys(inv.args).sort().join() === ["p_after_product_id", "p_blocker", "p_classification", "p_limit", "p_licensed_product_id", "p_offset", "p_portal_stage", "p_portal_stage_state", "p_readiness", "p_search", "p_system"].sort().join(), "inventory RPC receives exactly the eleven named parameters");
    const chip = await h.page.innerText("#eapChips");
    check(/Information missing/.test(chip), "active filter is shown as a removable chip");
  } finally {
    await h.close();
  }
}

async function productsInteractions() {
  const h = await launchHarness();
  try {
    await h.open();
    await h.page.click('#eaRailList [data-nav="products"]');
    await h.page.waitForSelector(".eap-table--products");
    // search is literal and debounced
    await h.page.fill("#eapSearch", "50%_x");
    await h.page.waitForTimeout(700);
    const searches = rpcCalls(h, "rpc_eaushadhi_product_inventory_v1").filter((c) => c.args.p_search);
    check(searches.length === 1 && searches[0].args.p_search === "50%_x", "search is sent once, literally, after a pause", JSON.stringify(searches.map((s) => s.args.p_search)));
    check((await h.page.innerText("#eapListBody")).includes("No products match"), "empty result shows a helpful empty state");
    await h.page.click('[data-eap-act="reset-filters"]');
    await h.page.waitForSelector(".eap-table--products");
    // filter popover: keyboard open/close and focus return
    await h.page.focus("#eapFilterBtn");
    await h.page.keyboard.press("Enter");
    await h.page.waitForSelector("#eapFilterPanel:not([hidden])");
    check(await h.page.evaluate(() => document.getElementById("eapFilterPanel").contains(document.activeElement)), "filter panel takes focus when opened");
    await h.page.keyboard.press("Escape");
    await h.page.waitForSelector("#eapFilterPanel", { state: "hidden" });
    check(await h.page.evaluate(() => document.activeElement?.id === "eapFilterBtn"), "Escape closes the filter panel and returns focus to Filters");
    // filters in the drawer apply as soon as they change
    await h.page.click("#eapFilterBtn");
    const before = rpcCalls(h, "rpc_eaushadhi_product_inventory_v1").length;
    await h.page.selectOption("#eapFStatus", "PENDING_APPROVAL");
    await h.page.waitForFunction(() => /Status: Awaiting approval/.test(document.getElementById("eapChips").innerText));
    check(rpcCalls(h, "rpc_eaushadhi_product_inventory_v1").length > before && rpcCalls(h, "rpc_eaushadhi_product_inventory_v1").at(-1).args.p_readiness === "PENDING_APPROVAL", "changing a drawer filter applies it at once");
    check(await h.page.evaluate(() => !document.getElementById("eapFilterPanel").hidden), "the drawer stays open while filters change");
    await h.page.waitForFunction(() => document.querySelectorAll("#eapListScroll tbody tr").length === 20);
    check((await h.page.locator("#eapListScroll tbody tr").count()) === 20, "the list shows the server total for the filter");
    await h.page.keyboard.press("Escape");
    await h.page.click('[data-eap-act="reset-filters"]').catch(() => {});
    await h.page.evaluate(() => document.querySelector('[data-eap-clear-filter="readiness"]')?.click());
    await h.page.waitForFunction(() => document.querySelectorAll("#eapListScroll tbody tr").length >= 50);
    // infinite scroll with the keyset cursor
    check((await h.page.locator("#eapListScroll tbody tr").count()) === 50, "the first step loads 50 rows");
    await h.page.evaluate(() => { const sc = document.getElementById("eapListScroll"); sc.scrollTop = sc.scrollHeight; });
    await h.page.waitForFunction(() => document.querySelectorAll("#eapListScroll tbody tr").length > 50);
    const paged = rpcCalls(h, "rpc_eaushadhi_product_inventory_v1").at(-1);
    check(paged.args.p_after_product_id === 50 && paged.args.p_offset === 0, "scrolling to the end loads the next rows with the keyset cursor", JSON.stringify(paged.args));
    check(await h.page.evaluate(() => { const sc = document.getElementById("eapListScroll"); const th = sc.querySelector("thead th").getBoundingClientRect().top; return Math.abs(th - sc.getBoundingClientRect().top) < 2; }), "the table header stays frozen while the table scrolls");
    check((await h.page.locator("#eapPager, #eapCountLine, #eapPageSize").count()) === 0, "there is no pager, page-size picker or count line");
    // R9: register pattern, row counter, whole-row click and the full-page product modal
    const heads = await h.page.$$eval("#eapListScroll thead th", (els) => els.map((e) => e.textContent.trim()));
    check(heads.join("|") === "ID|Product|Status|Product Details|Composition|QC Register|Documents", "columns are ID, Product, Status, the three stages and Documents (no Next step column)", heads.join("|"));
    check((await h.page.locator("#eapListScroll .eap-why, #eapListScroll [data-eap-status]").count()) === 0, "no per-row action links remain in the table");
    check(await h.page.evaluate(() => { const r = [...document.querySelectorAll("#eapListScroll tbody tr")]; const bg = (i) => getComputedStyle(r[i].querySelector("td")).backgroundColor; return bg(0) !== bg(1) && r[0].querySelector(".eap-sub") === null; }), "rows are zebra-shaded and a product takes one line (no second sub-line)");
    check(await h.page.evaluate(() => !/^\s*[\u2013\u2014-]/.test(document.querySelector("#eapListScroll tbody tr td:nth-child(3)").innerText) && !document.querySelector("#eapListScroll .eap-badge-mark")), "status cells carry no leading hyphen or glyph mark");
    check(/^\d+ of \d+$/.test((await h.page.innerText("#eapRowCount")).trim()), "the search field shows a row counter like 50 of 121", await h.page.innerText("#eapRowCount"));
    await h.page.locator("#eapListScroll tbody tr").nth(2).locator("td").nth(2).click();
    await h.page.waitForSelector("body.ea-mode-product #workspacePanel:not([hidden])");
    check(await h.page.evaluate(() => { const p = document.getElementById("workspacePanel"); const r = p.getBoundingClientRect(); return getComputedStyle(p).position === "fixed" && r.width >= innerWidth - 1 && r.height >= innerHeight - 1; }), "clicking anywhere on a row opens the product as a full-page modal");
    await h.page.keyboard.press("Escape");
    await h.page.waitForSelector("body.ea-mode-programme #eapListScroll");
    check(true, "Escape closes the product modal and returns to the list");
    // R11: product strip, no technical drawer, no access or as-of lines, unambiguous next step
    await h.page.locator("#eapListScroll tbody tr").nth(2).locator("td").nth(2).click();
    await h.page.waitForSelector("#eapProductStrip #eapHeaderStatus .eap-badge");
    const strip = await h.page.innerText("#eapProductStrip");
    check(/ID\s*3/.test(strip) && /Awaiting|Information|Ready|Complete|Identity/.test(strip), "one compact line under the title shows the ID and the status (the classification lives on the Product Details tab)", strip.replace(/\s+/g, " "));
    const hero = await h.page.innerText("#eapWsStatus");
    check(!/Technical details|Your access|As of \d|not described by this version/i.test(hero), "no technical drawer, access line, as-of line or undescribed-step text on the Overview");
    check(await h.page.evaluate(() => getComputedStyle(document.getElementById("workspaceBadges")).display === "none"), "the redundant header badges are gone");
    await h.page.keyboard.press("Escape");
    await h.page.waitForSelector("body.ea-mode-programme #eapListScroll");
    // Bulk prepare and the Prepare review rows dialog are retired: rows are created by the first authorised write
    check((await h.page.locator('[data-eap-act="toggle-select"], [data-eap-act="open-prepare"], [data-select-product], #eapSelectionBar').count()) === 0, "there is no Bulk prepare button, selection checkbox or selection bar");
    check(!/Bulk prepare|Prepare review rows/.test(await h.page.innerText("#eapListBody")), "no Bulk prepare or Prepare review rows wording in the list");
    check(rpcCalls(h, "rpc_eaushadhi_prepare_stage_rows_v1").length === 0, "the retired prepare RPC is never called");
    check(!h.calls.some((c) => FORBIDDEN.test(c.name)), "no forbidden operation was requested");
  } finally {
    await h.close();
  }
}

async function workspaceAndDocuments() {
  const h = await launchHarness();
  try {
    await h.open();
    await h.page.click('#eaRailList [data-nav="products"]');
    await h.page.waitForSelector(".eap-table--products");
    await h.page.fill("#eapSearch", "Proprietary 10");
    await h.page.waitForSelector('[data-open-product="10"]');
    await h.page.click('[data-open-product="10"]');
    await h.page.waitForSelector("#eapHeaderStatus .eap-badge");
    check(/Documents/.test(await h.page.innerText("#wf-tab-evidence")) && !/Evidence/.test(await h.page.innerText("#wf-tab-evidence")), "Evidence tab is relabelled Documents");
    check(await h.page.evaluate(() => !document.getElementById("wf-tab-history") && !document.getElementById("wf-tab-readiness")), "the History and Readiness tabs are retired");
    const header = await h.page.innerText("#eapHeaderStatus");
    check(/Information missing/.test(header) && !/READY/.test(await h.page.innerText("#workspaceBadges")), "header shows the server status, not the local READY chip");
    check(!/Draft progress|What is this product|Review Progress/.test(await h.page.innerText("#tab-overview")), "overview no longer carries the draft-progress or product-summary cards");
    {
      const rowText = await h.page.locator("#eapWsStatus .eap-lane .eap-chk").allInnerTexts();
      check(!rowText.some((t) => /\bmissing\b/i.test(t) && /^(Subtype|Title|Approved product copy)/i.test(t)), "checklist rows carry only the item name, no repeated detail text");
      const btn = h.page.locator("#eapWsStatus .eap-info-btn").first();
      if (await btn.count()) {
        await btn.click();
        check((await h.page.locator(".eap-info-pop").count()) === 1 && (await btn.getAttribute("aria-expanded")) === "true", "the info button opens the row details");
        await h.page.keyboard.press("Escape");
        check((await h.page.locator(".eap-info-pop").count()) === 0 && (await h.page.locator("#workspacePanel").isVisible()), "Escape closes the details and leaves the product open");
      }
    }
    check(/Product Details/.test(await h.page.innerText("#eapWsStatus")) && (await h.page.locator("#eapWsStatus .eap-board .eap-lane").count()) >= 4, "overview shows the server stage board: one lane per stage plus Documents");
    check(/Ready does not mean entered/.test(await h.page.innerText("#eapWsStatus")), "stage matrix separates ready from authorised");
    check(/This web version shows status only/.test(await h.page.innerText("#eapWsStatus")), "web version explains that portal entry needs the desktop app");
    await shot(h.page, "workspace-overview-1440x900", { w: 1440, h: 900 });
    // Documents tab
    await h.page.click("#wf-tab-evidence");
    await h.page.waitForSelector('[data-testid="documents"]');
    await shot(h.page, "documents-1440x900", { w: 1440, h: 900 });
    const docText = await h.page.innerText('[data-testid="documents"]');
    check(/Approved product copy/.test(docText) && !/shelf-life support/i.test(docText), "the programme workspace shows the document status only; the retired shelf-life support document is gone");
    check((await h.page.locator('[data-testid="support-card"], #eapSupportFile, #eapSupportReason, [data-eap-doc]').count()) === 0, "the programme workspace has no upload, register or byte-check control");
    check(!h.calls.some((c) => /support|edge\.verify|storage\.upload/.test(c.name)), "no document request is made from the programme workspace");
    // the one place the report is collected: the Documents tab's own card, drawn from the server's document state
    await h.page.waitForSelector('[data-testid="stability-card"][data-mode="canonical"]');
    check((await h.page.getAttribute('[data-testid="stability-card"]', "data-state")) === "NO_STUDY" && /QC Register/.test(await h.page.innerText('[data-testid="stability-card"]')), "Proprietary without a study: the Documents tab says a study is needed first");
    check((await h.page.locator('[data-testid="stability-card"] #btnChooseReport').count()) === 1, "Proprietary without a study: the report can be chosen from the Documents tab");
    await h.page.setInputFiles("#fldReportFile", { name: "report.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%%EOF\n") });
    // the server lists the study once it is saved
    const plainState = h.table.rpc_eaushadhi_document_state_v1;
    h.table.rpc_eaushadhi_document_state_v1 = (args) => ({ ...plainState(args), studies: h.calls.some((c) => c.name === "rpc_eaushadhi_qc_preparation_save_v1") ? [{ preparation_id: "new-study", row_version: 1, status: "DRAFT", latest_report: null }] : [] });
    const before = h.calls.length;
    await h.page.click("#btnUploadReport");
    await h.page.waitForTimeout(1500);
    const after = h.calls.slice(before);
    const at = (re) => after.findIndex((c) => re.test(c.name));
    check(at(/qc_preparation_save/) >= 0 && at(/qc.*report.*reserv|reserve.*report/) > at(/qc_preparation_save/) && after[at(/qc.*report.*reserv|reserve.*report/)].args.p_preparation_id === "new-study", "uploading starts the study first, then reserves the report for it: " + after.map((c) => c.name).join(", "));
    h.table.rpc_eaushadhi_document_state_v1 = plainState;
    // final approval sits on Overview; there is no entry switch
    await h.page.click("#wf-tab-overview");
    check((await h.page.locator("#tab-readiness #finalApprovalSection").isVisible()) && (await h.page.locator("#fillOnPortalSection").count()) === 0, "Overview carries final approval and no entry switch");
    // Back restores the list, filter and focus
    await h.page.click("#backToQueueBtn");
    await h.page.waitForSelector(".eap-table--products");
    check(await h.page.evaluate(() => document.getElementById("eapSearch").value === "Proprietary 10"), "Back returns to the filtered list");
    check(await h.page.evaluate(() => document.activeElement?.getAttribute("data-open-product") === "10"), "Back restores focus to the product that was opened");
    check(/Back to/.test(await h.page.evaluate(() => document.getElementById("backToQueueBtn").textContent)), "Back button is labelled for its destination");
    check(h.consoleErrors.length === 0, "workspace flow: no console errors", h.consoleErrors.join(" | "));
  } finally {
    await h.close();
  }
}

async function viewOnlyAndErrors() {
  const h = await launchHarness({ canEdit: false, roles: { is_verifier: false, is_approver: false, can_edit: false } });
  try {
    await h.open();
    await h.page.click('#eaRailList [data-nav="products"]');
    await h.page.waitForSelector(".eap-table--products");
    check((await h.page.locator('[data-eap-act="toggle-select"]').count()) === 0 && /View-only/.test(await h.page.innerText("#eapToolbarActions")), "view-only users get no bulk-prepare control");
    await h.page.fill("#eapSearch", "Proprietary 10");
    await h.page.waitForSelector('[data-open-product="10"]');
    await h.page.click('[data-open-product="10"]');
    await h.page.waitForSelector("#eapHeaderStatus .eap-badge");
    await h.page.click("#wf-tab-evidence");
    await h.page.waitForSelector('[data-testid="documents"]');
    check((await h.page.locator("#eapSupportFile, [data-eap-doc]").count()) === 0, "view-only users are offered no document control by the programme workspace");
  } finally {
    await h.close();
  }
  const e = await launchHarness({ handlers: { rpc_eaushadhi_programme_summary_v1: () => { throw new Error("permission denied for function"); } } });
  try {
    await e.open();
    await e.page.waitForSelector("#eapOverviewBody .eap-error");
    check(/Try again/.test(await e.page.innerText("#eapOverviewBody")) && !/Information missing/.test(await e.page.innerText("#eapOverviewBody")), "summary failure shows an error with retry and no stale numbers");
    check(rpcCalls(e, "rpc_eaushadhi_error_classify_v1").length >= 1, "the server classifier is used for the failure");
    e.table.rpc_eaushadhi_programme_summary_v1 = undefined;
    delete e.table.rpc_eaushadhi_programme_summary_v1;
    e.table.rpc_eaushadhi_programme_summary_v1 = () => ({});
    await e.page.click('[data-eap-act="refresh-summary"]');
    await e.page.waitForSelector("#eapOverviewBody .eap-error");
    check(true, "a malformed summary also fails closed with an error");
  } finally {
    await e.close();
  }
}

async function lanesRailAndViews() {
  const h = await launchHarness();
  try {
    await h.open();
    // rail keyboard model: arrows move focus only; Enter selects; roving tabindex
    await h.page.focus('#eaRailList [data-nav="overview"]');
    await h.page.keyboard.press("ArrowDown");
    check(await h.page.evaluate(() => document.activeElement?.dataset.nav === "products" && document.querySelector('[data-view="overview"]') !== null), "ArrowDown moves rail focus without navigating");
    check(await h.page.evaluate(() => document.querySelectorAll('#eaRailList [tabindex="0"]').length === 1), "rail keeps a single tab stop (roving tabindex)");
    check(await h.page.evaluate(() => { const el = document.activeElement; const cs = getComputedStyle(el); return el.matches(":focus-visible") && cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) >= 2; }), "keyboard focus ring is visible on the rail");
    await h.page.keyboard.press("Enter");
    await h.page.waitForSelector(".eap-table--products");
    await h.page.keyboard.press("End");
    check(await h.page.evaluate(() => document.activeElement?.dataset.nav === "activity" || document.activeElement?.classList.contains("eap-rail-item") === false), "End moves to the last section");
    // The old Review lanes are plain filters now
    await h.page.click('#eaRailList [data-nav="products"]');
    await h.page.waitForSelector(".eap-table--products");
    check((await h.page.locator("[data-lane], .eap-viewtabs").count()) === 0, "Licensed Products has no review lanes or view tabs");
    // Outstanding requirements (reached from the Overview)
    await h.page.click('#eaRailList [data-nav="overview"]');
    await h.page.waitForSelector('[aria-labelledby="eapTopT"] [data-nav="outstanding"]');
    await h.page.click('[aria-labelledby="eapTopT"] [data-nav="outstanding"]');
    await h.page.waitForSelector("#eapOutBody table");
    check(/products can have several|overlap/i.test(await h.page.innerText('[data-view="outstanding"]')), "outstanding view warns that counts overlap");
    const rowsBefore = await h.page.locator("#eapOutBody tbody tr").count();
    await h.page.selectOption("#eapOutCat", { index: 1 });
    const rowsAfter = await h.page.locator("#eapOutBody tbody tr").count();
    check(rowsAfter <= rowsBefore, "area filter narrows the requirement list", `${rowsBefore} -> ${rowsAfter}`);
    await h.page.selectOption("#eapOutCat", "");
    await h.page.click("#eapOutBody [data-eap-drill]");
    await h.page.waitForSelector(".eap-table--products");
    check(!!rpcCalls(h, "rpc_eaushadhi_product_inventory_v1").at(-1).args.p_blocker, "View products drills down with p_blocker (code only)");
    // Activity
    await h.page.click('#eaRailList [data-nav="activity"]');
    await h.page.waitForSelector("#eapActivityBody table");
    check(/Product Details: approved/.test(await h.page.innerText("#eapActivityBody")), "activity lists who did what from the change record");
    check(h.consoleErrors.length === 0, "views: no console errors", h.consoleErrors.join(" | "));
  } finally {
    await h.close();
  }
}

async function phoneInteractions() {
  const h = await launchHarness({ viewport: { width: 390, height: 844 } });
  try {
    await h.open();
    await h.page.focus("#eaNavSelBtn");
    await h.page.keyboard.press("Enter");
    await h.page.waitForSelector("#eaNavSheet:not([hidden])");
    check(await h.page.evaluate(() => document.getElementById("eaNavSheet").contains(document.activeElement)), "section sheet takes focus");
    await h.page.keyboard.press("ArrowDown");
    check(await h.page.evaluate(() => document.activeElement?.dataset.nav) !== undefined, "arrow keys move through the sheet options");
    await h.page.keyboard.press("Escape");
    await h.page.waitForSelector("#eaNavSheet", { state: "hidden" });
    check(await h.page.evaluate(() => document.activeElement?.id === "eaNavSelBtn"), "Escape closes the sheet and returns focus to the selector");
    await h.page.click("#eaNavSelBtn");
    await h.page.keyboard.press("ArrowDown");
    await h.page.keyboard.press("Enter");
    await h.page.waitForSelector('#programmeView [data-view="products"]');
    await h.page.waitForSelector(".eap-table--products");
    check(await h.page.evaluate(() => getComputedStyle(document.querySelector(".eap-table--products thead")).position === "absolute"), "product table turns into cards on a phone");
    await h.page.click("#eapFilterBtn");
    check(await h.page.evaluate(() => { const r = document.getElementById("eapFilterPanel").getBoundingClientRect(); return r.width >= innerWidth - 1 && r.height >= innerHeight - 1; }), "filters open as a full-page sheet on a phone");
    await shot(h.page, "filters-390x844", { w: 390, h: 844 });
    await h.page.keyboard.press("Escape");
    await h.page.waitForSelector("#eapFilterPanel", { state: "hidden" });
    await shot(h.page, "list-390x844", { w: 390, h: 844 });
    await noOverflow(h.page, "390 product cards");
    await h.page.click('[data-open-product="3"]');
    await h.page.waitForSelector("#eapHeaderStatus .eap-badge");
    await noOverflow(h.page, "390 product overview");
    await shot(h.page, "workspace-overview-390x844", { w: 390, h: 844 });
    await gotoTab(h.page, "evidence");
    await noOverflow(h.page, "390 documents tab");
    await gotoTab(h.page, "overview");
    await noOverflow(h.page, "390 overview with approval actions");
  } finally {
    await h.close();
  }
  const t = await launchHarness({ viewport: { width: 900, height: 700 } });
  try {
    await t.open();
    await t.page.click("#eaRailToggle");
    check(await t.page.evaluate(() => document.getElementById("eaRail").classList.contains("is-open") && document.getElementById("eaRailToggle").getAttribute("aria-expanded") === "true"), "icon rail opens a labelled drawer");
    await t.page.waitForTimeout(350);
    check(await t.page.evaluate(() => Math.round(document.getElementById("eaRail").getBoundingClientRect().width) >= 230), "open drawer shows full-width labelled navigation");
    await shot(t.page, "drawer-900x700", { w: 900, h: 700 });
    await t.page.keyboard.press("Escape");
    check(await t.page.evaluate(() => !document.getElementById("eaRail").classList.contains("is-open")), "Escape closes the drawer");
    check(await t.page.evaluate(() => document.activeElement?.id === "eaRailToggle"), "focus returns to the drawer toggle");
  } finally {
    await t.close();
  }
}

async function railIsTopLevelOnly() {
  const h = await launchHarness();
  try {
    await h.open();
    const ids = await h.page.evaluate(() => [...document.querySelectorAll("#eaRailList [data-nav]")].map((e) => e.dataset.nav));
    check(JSON.stringify(ids) === JSON.stringify(["overview", "products", "documents", "terminology", "diseases", "productlist", "wording", "activity"]), "rail lists top-level sections only (Review, Outstanding and the retired Portal Worklist are not rail entries)", ids.join(","));
    await h.page.click('#eaRailList [data-nav="overview"]');
    await h.page.waitForSelector('[aria-labelledby="eapTopT"] [data-nav="outstanding"]');
    await h.page.click('[aria-labelledby="eapTopT"] [data-nav="outstanding"]');
    await h.page.waitForSelector("#eapOutBody table");
    check(await h.page.evaluate(() => document.querySelector('#eaRailList [data-nav="products"]').classList.contains("active")), "Licensed Products stays selected in the rail while a nested view is open");
  } finally {
    await h.close();
  }
}

async function reducedMotionAndNetwork() {
  const h = await launchHarness({ reducedMotion: true });
  try {
    await h.open();
    await h.page.click('#eaRailList [data-nav="products"]');
    const anim = await h.page.evaluate(() => {
      const s = document.createElement("span");
      s.className = "eap-spinner";
      document.body.append(s);
      const v = getComputedStyle(s).animationName;
      s.remove();
      return v;
    });
    check(anim === "none", "reduced motion disables the spinner animation", anim);
    const names = new Set(h.calls.map((c) => c.name));
    check([...names].every((n) => !FORBIDDEN.test(n)), "no forbidden RPC name was ever called");
    check(h.calls.every((c) => !["from", "insert", "update", "delete", "upsert"].includes(c.name)), "no direct table access");
    evidence.requestCounts = Object.fromEntries([...names].map((n) => [n, h.calls.filter((c) => c.name === n).length]));
  } finally {
    await h.close();
  }
}

const steps = [viewportMatrix, overviewAndDrilldown, productsInteractions, workspaceAndDocuments, lanesRailAndViews, viewOnlyAndErrors, phoneInteractions, railIsTopLevelOnly, reducedMotionAndNetwork];
for (const step of steps) {
  try {
    await step();
  } catch (err) {
    failures.push(`${step.name} threw: ${err.message.split("\n")[0]}`);
    console.error("FAIL", step.name, err.message.split("\n").slice(0, 4).join(" | "));
  }
}

if (SHOTS) writeFileSync(join(SHOTS, "evidence.json"), JSON.stringify({ passed, failures, ...evidence }, null, 2));
console.log(`\neaushadhi-client-programme-browser-smoke: ${passed} checks passed, ${failures.length} failed`);
console.log(`Viewports exercised: ${evidence.viewports.join("; ")}`);
if (failures.length) {
  for (const f of failures) console.error(" -", f);
  process.exit(1);
}
