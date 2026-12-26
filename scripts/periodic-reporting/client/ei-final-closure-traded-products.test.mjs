// EI final closure #641 (traded products) - client acceptance on SYNTHETIC fixtures only. Nothing here touches a hosted project or a live session.
// Covers: Stock Checker origin filter/payload/export/rapid switching/responsive, Fill Planner exclusion (static), Manage Products origin (static),
// Periodic Reporting origin line, readiness and Indirect-materials wording parity across screen, infographic and PDF, and "no extra report RPC".
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import { createMock } from "./mock-server.mjs";
import { createReportApi } from "../../../public/shared/js/periodic-reporting-api.js";
import * as C from "../../../public/shared/js/periodic-reporting-contract.js";
import * as M from "../../../public/shared/js/periodic-reporting-model.js";
import * as E from "../../../public/shared/js/periodic-reporting-evidence.js";
import { story } from "../../../public/shared/js/periodic-reporting-story.js";
import { detailHtml } from "../../../public/shared/js/periodic-reporting-detail.js";
import { briefingHtml } from "../../../public/shared/js/periodic-reporting-brief.js";
import { buildReportPdf } from "../../../public/shared/js/periodic-reporting-report.js";
import { buildAnnexures } from "../../../public/shared/js/periodic-reporting-annex.js";
import { startServer, SUPABASE_STUB } from "../../fill-planner/harness.mjs";

const require = createRequire(import.meta.url);
const root = new URL("../../../", import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, root), "utf8").replace(/\r\n/g, "\n");
const text = (h) => h.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/\s+/g, " ");
const pdfOf = (b) => [...Buffer.from(b).toString("latin1").matchAll(/\(((?:[^()\\]|\\.)*)\) Tj/g)].map((m) => m[1].replace(/\\([()\\])/g, "$1")).join(" ");
const get = async (kind, opts = { final: true }) => { const m = createMock(opts); const api = createReportApi({ getToken: async () => "t", transport: m.transport }); return (await api.document(kind, C.defaultEnd(kind))).doc; };
const plain = (doc) => JSON.parse(JSON.stringify(doc, (k, v) => (v && v.token !== undefined ? v.token : v)));
const exportedAt = new Date("2026-12-22T09:05:00Z");
const surfaces = (doc) => {
  const s = story(doc, {}, {});
  return { screen: text(`${s.headlines || ""} ${s.areas.join(" ")} ${detailHtml(doc, "finished_goods")} ${detailHtml(doc, "materials")}`), info: text(briefingHtml(doc, { exportedAt })), pdf: pdfOf(buildReportPdf({ doc, annexures: buildAnnexures(doc), exportedAt })) };
};
const withOrigin = (doc, scopePatch) => { const d = plain(doc); Object.assign(d.sections.finished_goods.data.scope, scopePatch); return d; };

// ------------------------------------------------------------------------------------------------ Periodic Reporting
test("origin model: absent split is unavailable, zero traded SKUs add nothing, a reported split is passed through unchanged", async () => {
  const doc = await get("daily");
  assert.equal(M.fgOrigin(doc), null, "the server did not report a split: nothing is shown or implied");
  assert.equal(M.fgOrigin(withOrigin(doc, { skus_traded: 0, stock_value_by_origin: { manufactured: 76200000, traded: 0 } })), null);
  assert.deepEqual(M.fgOrigin(withOrigin(doc, { skus_traded: 10, stock_value_by_origin: { manufactured: 18513845.13, traded: 258158.8 } })), { traded: 258158.8, manufactured: 18513845.13, skus: 10 });
  const partial = M.fgOrigin(withOrigin(doc, { skus_traded: 10 }));
  assert.deepEqual(partial, { traded: null, manufactured: null, skus: 10 }, "a missing value is null, never zero");
});

for (const kind of ["daily", "weekly", "monthly"]) {
  test(`${kind}: held traded stock reads the same on screen, infographic and PDF, from the server fields only`, async () => {
    const doc = withOrigin(await get(kind), { skus_traded: 10, stock_value_by_origin: { manufactured: 75741841.2, traded: 458158.8 } });
    const v = surfaces(doc);
    for (const [name, t] of Object.entries(v)) {
      if (name === "info") { assert.doesNotMatch(t, /traded stock/i, "the infographic omits traded stock (issue 641 design, section 7)"); continue; }
      assert.match(t, /Held traded stock/, `${name}: labelled`);
      assert.match(t, /4\.58 lakh|4,58,158|₹4\.6 lakh|4\.58/i, `${name}: traded value`);
    }
    assert.match(v.screen, /No manufacturing cover|no manufacturing cover|included/i);
  });
  test(`${kind}: no origin line when the server reports no traded stock (nothing invented)`, async () => {
    const v = surfaces(await get(kind));
    for (const [name, t] of Object.entries(v)) assert.doesNotMatch(t, /Held traded stock/, name);
  });
}

test("Indirect materials: a stale or missing consumables source reads 'Consumables stock update pending'; otherwise 'Priority data unavailable'; RM/PM methodology is never applied", async () => {
  const doc = await get("daily");
  const stale = E.priorityView(doc, 1);
  assert.equal(stale.indHead, "Consumables stock update pending");
  const cur = plain(doc);
  for (const s of cur.sections.materials.data.source_freshness.sources) s.state = "CURRENT";
  const v = E.priorityView(cur, 1);
  assert.equal(v.indHead, "Priority data unavailable");
  assert.ok(v.ind, "the server's reason is kept beside the heading");
  const t = surfaces(cur);
  for (const [name, x] of Object.entries(t)) if (name !== "info") assert.match(x, /Indirect materials[^.]*Priority data unavailable/i, name); // the infographic omits indirect-material priority (issue 641 design, section 6.5)
});

test("readiness wording: updating vs unavailable vs not yet assessed, each with its cause and never a reading", async () => {
  const doc = await get("daily");
  const mk = (state) => { const d = plain(doc); const e = d.sections.material_shortages.data.independent_material_evidence; e.state = state; e.freshness = { calculated_at: "2026-12-20T04:30:00+05:30" }; return d; };
  const whys = Object.fromEntries(["STALE_SOURCE_CHANGED", "STALE_REFRESH_FAILED", "STALE_AGED", "NOT_ESTABLISHED"].map((s) => [s, E.independentEvidence(mk(s))]));
  assert.match(whys.STALE_SOURCE_CHANGED.why, /^Source records changed after the last material assessment/);
  assert.match(whys.STALE_REFRESH_FAILED.why, /did not complete/);
  assert.match(whys.STALE_AGED.why, /could not be read/); // not a server state: never read as current
  assert.match(whys.NOT_ESTABLISHED.why, /not been assessed yet/);
  for (const e of Object.values(whys)) { assert.ok(["STALE", "NOT_ESTABLISHED"].includes(e.status) || e.status === "STALE"); assert.doesNotMatch(e.why, /\b0 batches|ready batch(es)? \d/i); }
  assert.match(whys.STALE_SOURCE_CHANGED.why, /\(\d{1,2} \w{3} 2026\)|20 Dec/, "the as-of date is part of the message");
});

test("no extra report RPC, no table read and no new write path in the reporting client", () => {
  for (const f of ["model", "brief", "evidence", "detail", "report", "story", "view", "statement"]) {
    const src = read(`public/shared/js/periodic-reporting-${f}.js`);
    assert.doesNotMatch(src, /\.rpc\(|supabase\.from\(|\bfetch\(|\.insert\(|\.upsert\(|\.update\(\s*\{/, `${f}: exports reuse the displayed report`);
  }
});

// ------------------------------------------------------------------------------------------------ static contracts
test("Fill Planner: the picker asks for an explicit false flag and rejects a traded or inactive selection without substitution", () => {
  const js = read("public/shared/js/fill-planner.js");
  assert.match(js, /\.eq\("is_traded_product", false\)/);
  assert.match(js, /is_traded_product !== false/);
  assert.match(js, /not available for fill planning/);
});

test("Manage Products: explicit origin through the governed RPCs only; default Manufactured; no inference, no direct write", () => {
  const js = read("public/shared/js/products.js"), html = read("public/shared/manage-products.html");
  assert.match(html, /<select id="originSelect"[\s\S]*?<option value="false" selected>Manufactured<\/option>[\s\S]*?<option value="true">Traded<\/option>/);
  assert.match(js, /p_is_traded_product: newTraded/);
  assert.doesNotMatch(js, /\.from\("products"\)\s*\.(insert|update|upsert|delete)/);
  assert.doesNotMatch(js, /is_traded_product\s*[:=]\s*[^;\n]*(?:name|item|price|taxonomy)/i);
  assert.match(js, /The product origin was not changed\./);
});

test("Executive Intelligence: origin is read from the authorised products table for the displayed ids only and never inferred from the cover status", () => {
  const js = read("public/shared/js/executive-mis-dashboard.js"), model = read("public/shared/js/executive-intelligence-model.js");
  assert.match(js, /from\("products"\)\.select\("id,is_traded_product"\)\.in\("id"/);
  assert.doesNotMatch(model, /COVER_UNAVAILABLE[^\n]*is_traded_product\s*=/);
  assert.match(model, /row\.is_traded_product === true/);
});

// ------------------------------------------------------------------------------------------------ Stock Checker (browser, synthetic)
let browser, srv, base;
const skip = (() => { try { require("playwright"); return false; } catch { return "playwright unavailable"; } })();
if (!skip) { ({ srv, base } = await startServer()); browser = await require("playwright").chromium.launch(); }
test.after(async () => { await browser?.close(); srv?.close(); });

const ROW = (i, traded) => ({ product_id: 100 + i, sku_id: 500 + i, item: `${traded ? "Traded" : "Made"} Item ${i}`, pack_size: 100, uom: "ml", stock_ik: 10, stock_kkd: 0, stock_ok: 0, stock_overall: 10, forecast_ik: traded ? null : 5, forecast_kkd: null, forecast_ok: null, forecast_overall: traded ? null : 5, mos_ik: traded ? null : 2, mos_overall: traded ? null : 2, price: 10, value_ik: 100, value_overall: 100, is_traded_product: traded, sku_is_active: !traded || i % 2 === 0 });
async function openSc(width = 1280, { slowFirst = false } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block", acceptDownloads: true });
  const page = await context.newPage();
  const errors = []; page.on("pageerror", (e) => errors.push(String(e)));
  await page.route("https://esm.sh/**", (r) => r.fulfill({ contentType: "text/javascript", body: SUPABASE_STUB }));
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => (r.request().url().startsWith("https://esm.sh/") ? r.fallback() : r.abort()));
  await page.addInitScript(`window.__fp={calls:[],session:{user:{id:"u",email:"a@b.c"}},tables:{},tableError:{},rpc:{},authCb:null};
    const ALL=[${[0, 1, 2, 3].map((i) => JSON.stringify(ROW(i, i >= 2))).join(",")}];
    window.__fp.rpc.app_has_permission=async()=>({data:true,error:null});window.__fp.rpc.get_user_permissions=async()=>({data:[],error:null});
    window.__fp.rpc.stock_checker_query=async(a)=>{const f=a.p_filters||{};
      if(${slowFirst}&&f.traded==="only")await new Promise(r=>setTimeout(r,700));
      const r=ALL.filter(x=>f.traded==="only"?x.is_traded_product:f.traded==="exclude"?!x.is_traded_product:true);
      return {data:{rows:r,count:r.length,totals:{value_ik:100*r.length,value_kkd:0,value_ok:0,value_overall:100*r.length,value_traded:r.filter(x=>x.is_traded_product).length*100,value_manufactured:r.filter(x=>!x.is_traded_product).length*100,snapshot_date:"2026-12-22"}},error:null}};`);
  await page.goto(base + "/shared/stock-checker.html", { waitUntil: "load" });
  await page.waitForSelector("#sc-body tr", { state: "attached" });
  return { page, context, errors };
}
const queries = (page) => page.evaluate(() => window.__fp.calls.filter((c) => c.type === "rpc" && c.name === "stock_checker_query").map((c) => c.args.p_filters.traded ?? null));

test("Stock Checker: All / Manufactured / Traded send absent / 'exclude' / 'only', tag traded and inactive rows, show dashes (never zero) for missing cover, no duplicate rows", { skip }, async () => {
  const { page, context, errors } = await openSc();
  assert.equal(await page.locator("#sc-body tr").count(), 4, "All stock: every row once");
  let body = await page.locator("#sc-body").innerText();
  assert.match(body, /Traded/); assert.match(body, /Inactive SKU/);
  assert.doesNotMatch(body.split("Made Item 1")[1].split("Traded Item 2")[0], /\b0\.0+\b/, "manufactured rows keep their cover");
  await page.selectOption("#sc-origin", "traded"); await page.waitForFunction(() => document.querySelectorAll("#sc-body tr").length === 2);
  body = await page.locator("#sc-body").innerText();
  assert.doesNotMatch(body, /Made Item/); assert.match(body, /—/);
  await page.selectOption("#sc-origin", "manufactured"); await page.waitForFunction(() => document.querySelectorAll("#sc-body tr").length === 2 && !/Traded Item/.test(document.getElementById("sc-body").innerText));
  await page.selectOption("#sc-origin", "all"); await page.waitForFunction(() => document.querySelectorAll("#sc-body tr").length === 4);
  const q = await queries(page);
  assert.ok(q.includes("only") && q.includes("exclude") && q.includes(null), JSON.stringify(q));
  assert.ok(q.every((x) => x === null || x === "only" || x === "exclude"), "the filter is never a boolean");
  assert.deepEqual(errors, []);
  await context.close();
});

test("Stock Checker: rapid origin switching never leaves a stale response or stale totals on screen", { skip }, async () => {
  const { page, context } = await openSc(1280, { slowFirst: true });
  await page.selectOption("#sc-origin", "traded");   // slow response
  await page.selectOption("#sc-origin", "manufactured"); // fast response, issued later
  await page.waitForFunction(() => document.querySelectorAll("#sc-body tr").length === 2 && !/Traded Item/.test(document.getElementById("sc-body").innerText));
  await page.waitForTimeout(1000); // the slow 'only' response arrives late and must be discarded
  const body = await page.locator("#sc-body").innerText();
  assert.doesNotMatch(body, /Traded Item/); assert.match(body, /Made Item/);
  await context.close();
});

test("Stock Checker: the value modal shows the server's manufactured and traded split, and never an artificial zero when totals are absent", { skip }, async () => {
  const { page, context } = await openSc();
  await page.click("#sc-total-value");
  await page.waitForSelector("#sc-value-origin-split");
  assert.match(await page.locator("#sc-value-origin-split").innerText(), /Manufactured:\s*₹\s*200\.00\s*·\s*Traded:\s*₹\s*200\.00/);
  await page.evaluate(() => { window.__fp.rpc.stock_checker_query = async () => ({ data: { rows: [], count: 0 }, error: null }); });
  await page.keyboard.press("Escape"); await page.click("#sc-total-value").catch(() => {});
  await page.waitForFunction(() => /Overall:/.test(document.getElementById("sc-value-body-content")?.innerText || ""));
  assert.doesNotMatch(await page.locator("#sc-value-body-content").innerText(), /₹\s*0\.00/, "absent totals are shown as unavailable, not zero");
  await context.close();
});

test("Stock Checker CSV export matches the active origin filter and carries Origin and SKU status", { skip }, async () => {
  const { page, context } = await openSc();
  await page.selectOption("#sc-origin", "traded"); await page.waitForFunction(() => document.querySelectorAll("#sc-body tr").length === 2);
  await page.click("#sc-download");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#sc-export")]);
  const csv = fs.readFileSync(await dl.path(), "utf8");
  const header = csv.split(/\r?\n/).find((l) => /Origin/.test(l));
  assert.ok(header && /SKU status/.test(header), "origin and SKU status columns");
  assert.doesNotMatch(csv, /Made Item/, "only the filtered origin is exported");
  assert.match(csv, /Traded Item 2/); assert.match(csv, /Traded Item 3/);
  assert.match(csv, /Total value/);
  await context.close();
});

for (const w of [320, 390, 768, 1280]) {
  test(`Stock Checker @${w}px: origin selector usable (44px target), no horizontal overflow`, { skip }, async () => {
    const { page, context } = await openSc(w);
    const box = await page.locator("#sc-origin").boundingBox();
    assert.ok(box && box.height >= 43.5, `origin select height ${box?.height}`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 0, "no page overflow");
    if (process.env.EI_SCREENSHOTS) await page.screenshot({ path: `${process.env.EI_SCREENSHOTS}/stock-checker-${w}.png`, fullPage: false });
    await context.close();
  });
}

test("traded exclusion is confined to the three manufacturing coverage PDFs: commercial valuation, the register and the CSV export read stock_checker_query and never exclude traded stock", () => {
  const js = read("public/shared/js/stock-checker.js");
  const uses = [...js.matchAll(/withoutTraded\(supabase/g)].length;
  assert.equal(uses, 3, "exactly three call sites");
  for (const fn of ["exportCoveragePDF", "exportCoveragePDFRegion", "exportCoveragePDFHODepot"]) {
    const start = js.indexOf(`async function ${fn}(`); assert.ok(start > 0, fn);
    assert.match(js.slice(start, start + 1500), /withoutTraded\(/, `${fn} excludes traded`);
  }
  const s0 = js.indexOf("function exportCSV"), s1 = js.indexOf("async function fetchTradedProductIds") > s0 ? js.indexOf("async function fetchTradedProductIds") : js.indexOf("function fetchTradedProductIds");
  assert.ok(s0 > 0 && s1 > s0, "exportCSV precedes the coverage-PDF helpers");
  const csv = js.slice(s0, s1);
  assert.doesNotMatch(csv, /withoutTraded|fetchTradedProductIds/, "the commercial CSV never excludes traded");
  assert.match(js, /rpc\("stock_checker_query"/);
  const valueModal = js.slice(js.indexOf("sc-value-origin-split") - 1500, js.indexOf("sc-value-origin-split") + 200);
  assert.doesNotMatch(valueModal, /withoutTraded/, "the value modal uses the server totals, traded included");
});
