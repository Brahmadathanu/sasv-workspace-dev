// Supply Batch Plan chronology — browser acceptance against a MOCKED Supabase client.
// No network, production accounts or data. The page, shared modules and CSS are the real repository files;
// only supabaseClient.js and appAuth.js are replaced (route interception) with deterministic fixtures.
// Usage: node scripts/supply-batch-plan-chronology-browser.mjs [--shots <dir>]
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const shotsDir = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });

const MIME = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2" };
const server = http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  const f = path.join(root, p);
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": MIME[path.extname(f)] || "application/octet-stream" });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;

// ---- fixtures ---------------------------------------------------------------
const FIXTURE = `
const params = new URLSearchParams(location.search);
const mode = params.get("mock") || "";
window.__calls = [];
let id = 0;
const mk = (hid, pid, name, over) => ({
  batch_id: ++id, header_id: hid, product_id: pid, product_name: name, month_start: "2026-12-01", batch_no_seq: 1,
  batch_size: 100, source_rule: "preferred", bmr_id: 900 + id, mapped_bn: String(200 + id).padStart(4, "0"), mapped_size: 100,
  is_wip: false, map_status: "MAPPED", size_mismatch_label: null, bmr_linked_at: "2026-12-09T04:41:53.847395+00:00",
  commenced_on: null, commencement_log_id: null, commencement_activity: null, commencement_evidence_quality: "NO_EVIDENCE",
  chronology_status: "NO_COMMENCEMENT_EVIDENCE", chronology_conflict: false, chronology_review_required: false, ...over });
const ch = (status, over = {}) => ({ chronology_status: status, chronology_conflict: status === "CONFLICT",
  chronology_review_required: status.startsWith("REVIEW_"), ...over });
const early = { commenced_on: "2026-12-08", commencement_log_id: 24115, commencement_activity: "RM dispensation", commencement_evidence_quality: "QUALIFIED_DATE", is_wip: true, map_status: "WIP" };
const later = { commenced_on: "2026-12-11", commencement_log_id: 24200, commencement_activity: "Processing", commencement_evidence_quality: "QUALIFIED_DATE", is_wip: true, map_status: "WIP" };
const same = { commenced_on: "2026-12-09", commencement_log_id: 24175, commencement_activity: "RM dispensation", commencement_evidence_quality: "QUALIFIED_DATE", is_wip: true, map_status: "WIP" };
const unmapped = { bmr_id: null, mapped_bn: null, mapped_size: null, map_status: "UNMAPPED", bmr_linked_at: null, commencement_evidence_quality: null, ...ch("UNMAPPED") };
const sets = {
  33: [mk(33,1,"Naranokki",{...same,...ch("REVIEW_SAME_DAY")}), mk(33,2,"Brahmi Ghritham",{...later,...ch("VALID")}), mk(33,3,"Dhanwantharam Thailam",ch("NO_COMMENCEMENT_EVIDENCE"))],
  34: [mk(34,10,"Chandanadi Enna (Cheruthu)",{...early,...ch("CONFLICT")}), mk(34,11,"Karpasasthyadi Thailam",{...early,commencement_log_id:24113,...ch("CONFLICT")}),
       mk(34,12,"Kokilaksha Kashayam",{...same,...ch("REVIEW_SAME_DAY")}), mk(34,13,"Ksheerabala Enna",{...later,...ch("VALID")}), mk(34,14,"Ashokarishtam",ch("NO_COMMENCEMENT_EVIDENCE"))],
  35: [mk(35,20,"Mixed draft: valid later WIP",{...later,...ch("VALID")}), mk(35,21,"Mixed draft: earlier work",{...early,...ch("CONFLICT")}),
       mk(35,22,"Mixed draft: same-day",{...same,...ch("REVIEW_SAME_DAY")}), mk(35,23,"Mixed draft: identity unclear",{...ch("REVIEW_IDENTITY")}),
       mk(35,24,"Mixed draft: size differs",{size_mismatch_label:"BMR ≠ plan by +5", mapped_size:105, ...ch("NO_COMMENCEMENT_EVIDENCE")}),
       mk(35,25,"Mixed draft: not mapped",unmapped)],
  36: [mk(36,30,"Clean draft: valid later WIP",{...later,...ch("VALID")}), mk(36,31,"Clean draft: no work yet",ch("NO_COMMENCEMENT_EVIDENCE"))],
};
const headers = [
  { id: 36, plan_title: "Fixture clean draft", status: "draft", window_from: "2027-02-01", window_to: "2027-02-28", created_at: "2026-12-12", created_by: "u" },
  { id: 35, plan_title: "Fixture mixed draft", status: "draft", window_from: "2027-01-01", window_to: "2027-01-31", created_at: "2026-12-11", created_by: "u" },
  { id: 34, plan_title: "Batch Production Plan December 2026", status: "applied", window_from: "2026-12-01", window_to: "2026-12-31", created_at: "2026-12-01", created_by: "u" },
  { id: 33, plan_title: "Batch Production Plan November 2026", status: "applied", window_from: "2026-11-01", window_to: "2026-11-30", created_at: "2026-11-01", created_by: "u" },
];
const lines = (hid) => [{ product_id: 1, residual_qty: 0, header_id: hid }];
function data(table, filters) {
  const eq = (k) => filters.find((f) => f[0] === "eq" && f[1] === k)?.[2];
  const hid = Number(eq("header_id") ?? eq("id"));
  switch (table) {
    case "batch_plan_headers": return headers.filter((h) => filters.every(([op, k, v]) => (op === "eq" ? String(h[k]) === String(v) : op === "neq" ? String(h[k]) !== String(v) : true)));
    case "v_batch_plan_batches_status": {
      if (mode === "chrono-fail" && window.__cols?.includes("chronology_status")) return { error: { message: "column v_batch_plan_batches_status.chronology_status does not exist", code: "42703" } };
      let rows = (sets[hid] || []).map((r) => ({ ...r }));
      if (mode === "unknown-status") rows[0].chronology_status = "FUTURE_STATUS";
      if (mode === "null-flags") rows.forEach((r) => { r.chronology_conflict = null; });
      if (mode === "duplicate") rows = rows.concat([{ ...rows[0] }]);
      return rows;
    }
    case "v_batch_plan_mapping_rollup": { const r = sets[hid] || []; const un = r.filter((x) => x.bmr_id == null).length; return [{ header_id: hid, batches_total: r.length, batches_mapped: r.length - un, batches_unmapped: un }]; }
    case "v_batch_plan_rollup": return [{ header_id: hid, total_residual: 0 }];
    case "batch_plan_lines": return lines(hid);
    case "batch_plan_batches": return (sets[hid] || []).map((r) => ({ id: r.batch_id, bmr_id: r.bmr_id }));
    case "products": return [];
    default: return [];
  }
}
function builder(table) {
  const filters = []; let single = false; let cols = ""; let head = false; let update = null;
  const b = {
    select(c, o) { cols = c; head = !!o?.head; b._count = o?.count; return b; },
    update(v) { update = v; return b; },
    eq(k, v) { filters.push(["eq", k, v]); return b; }, neq(k, v) { filters.push(["neq", k, v]); return b; }, is(k, v) { filters.push(["is", k, v]); return b; },
    not(k, op, v) { filters.push(["not", k, v]); return b; }, in() { return b; }, order() { return b; }, limit() { return b; }, range() { return b; },
    single() { single = true; return b; }, maybeSingle() { single = true; return b; },
    then(res, rej) {
      window.__cols = cols;
      if (update) {
        window.__calls.push({ table, update, filters });
        if (mode === "apply-error") return Promise.resolve({ error: { message: "Cannot apply plan: 2 batches have unresolved commencement evidence", code: "P0001" } }).then(res, rej);
        return Promise.resolve({ data: null, error: null }).then(res, rej);
      }
      let out = data(table, filters);
      if (out && out.error) return Promise.resolve({ data: null, error: out.error }).then(res, rej);
      if (table === "batch_plan_batches") {
        const nul = filters.find((f) => f[0] === "is"); const nn = filters.find((f) => f[0] === "not");
        if (nul) out = out.filter((r) => r.bmr_id == null); if (nn) out = out.filter((r) => r.bmr_id != null);
      }
      const count = out.length;
      const result = { data: single ? out[0] ?? null : head ? null : out, error: single && !out.length ? { message: "no rows", code: "PGRST116" } : null, count };
      return Promise.resolve(result).then(res, rej);
    },
  };
  return b;
}
export const supabase = {
  from: builder,
  rpc: (n, a) => { window.__calls.push({ rpc: n, args: a }); return Promise.resolve({ data: [], error: null }); },
  auth: { getUser: async () => ({ data: { user: { id: "u1", email: "fixture@example.invalid" } }, error: null }),
          getSession: async () => ({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
};
export default supabase;
`;
const AUTH = `export const hasPermission = async () => true;
export const requireAuthAndPermission = async () => ({ ok: true });
export const getCurrentUserContext = async () => ({ user: { id: "u1" } });
export const getMyPermissions = async () => [];
export const getSessionUserEmail = async () => "fixture@example.invalid";
export default { hasPermission };`;

const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`); };

const browser = await chromium.launch();
async function open(viewport, query = "") {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.route(/supabaseClient\.js/, (r) => r.fulfill({ contentType: "text/javascript", body: FIXTURE }));
  await page.route(/appAuth\.js/, (r) => r.fulfill({ contentType: "text/javascript", body: AUTH }));
  await page.route(/cdnjs\.cloudflare\.com|esm\.sh|fonts\./, (r) => r.abort());
  await page.goto(`${base}/supply-batch-plan.html${query}`);
  await page.waitForSelector("#bpHeaderSel option", { state: "attached" });
  return { ctx, page, errors };
}
async function pickHeader(page, id) {
  await page.selectOption("#bpHeaderSel", String(id));
  await page.waitForFunction(() => document.querySelectorAll("#bpBatchesBody tr").length > 0 || true);
  await page.click('[aria-controls="tab-batches"]');
  await page.waitForTimeout(400);
}
const rowsText = (page) => page.$$eval("#bpBatchesBody tr", (trs) => trs.map((t) => t.innerText.replace(/\s+/g, " ").trim()));
const shot = async (page, name) => { if (shotsDir) await page.screenshot({ path: path.join(shotsDir, name), fullPage: false }); };

// 1. Applied December: conflicts are historical, informative, one row per batch
{
  const { ctx, page, errors } = await open({ width: 1366, height: 900 });
  await pickHeader(page, 34);
  const rows = await rowsText(page);
  check("Dec applied: one row per planned batch", rows.length === 5, `${rows.length} rows`);
  check("Dec applied: earlier work shows 'Work began before mapping' with evidence", rows[0].includes("Work began before mapping") && rows[0].includes("Mapped 9 Dec 2026") && rows[0].includes("RM dispensation") && rows[0].includes("log #24115"), rows[0].slice(0, 200));
  check("Dec applied: valid later WIP is not a conflict", rows[3].includes("Mapped before work began") && !rows[3].includes("began before mapping") && rows[3].includes("In progress"), rows[3].slice(0, 160));
  check("Dec applied: same-day is a review", rows[2].includes("Evidence review needed"));
  check("Dec applied: no-evidence is distinct", rows[4].includes("No work recorded yet"));
  const banner = await page.textContent("#bpChronologyBanner");
  check("Dec applied: banner says plan stays applied", /stays applied/.test(banner), banner.trim().slice(0, 160));
  check("No raw enum names visible in table", !/REVIEW_|NO_COMMENCEMENT|CONFLICT\b|UNMAPPED\b/.test((await rowsText(page)).join(" ")));
  await shot(page, "desktop-applied-december.png");
  await page.click('[aria-controls="tab-apply"]'); await page.waitForTimeout(500);
  const chk = await page.$eval("#checkNoWipConflicts", (e) => ({ cls: e.className, text: e.innerText.replace(/\s+/g, " ") }));
  check("Dec applied: review check is informative (warning), says no reapplication", chk.cls.includes("warning") && /no reapplication/i.test(chk.text), chk.text);
  const applyDisabled = await page.$eval("#btnApplyHeaderKebab", (b) => b.disabled).catch(() => true);
  check("Dec applied: apply remains disabled / read-only", applyDisabled);
  await shot(page, "desktop-applied-review-tab.png");
  check("Dec applied: no page errors", errors.length === 0, errors.join("; "));
  await ctx.close();
}
// 2. Applied November: zero conflicts
{
  const { ctx, page } = await open({ width: 1366, height: 900 });
  await pickHeader(page, 33);
  const banner = await page.textContent("#bpChronologyBanner");
  check("Nov applied: no conflicts reported", !/began before mapping/.test(banner) && /1 need|need evidence review|mapped before work began/.test(banner), banner.trim().slice(0, 160));
  await ctx.close();
}
// 3. Mixed draft: apply blocked, mapping + size mismatch + unmapped
{
  const { ctx, page } = await open({ width: 1366, height: 900 });
  await pickHeader(page, 35);
  const rows = await rowsText(page);
  check("Mixed draft: independent size mismatch shown", rows[4].includes("BMR ≠ plan by +5") && rows[4].includes("No work recorded yet"), rows[4].slice(0, 160));
  check("Mixed draft: unmapped row distinct from no-evidence", rows[5].includes("Unmapped") && rows[5].includes("Not mapped"), rows[5].slice(0, 120));
  check("Mixed draft: unmapped row keeps Pick BN mapping control", (await page.$$("#bpBatchesBody .bn-picker-btn")).length === 1);
  check("Mixed draft: identity review reason shown", rows[3].includes("cannot be reliably tied"));
  await shot(page, "desktop-mixed-draft-batches.png");
  await page.click('[aria-controls="tab-apply"]'); await page.waitForTimeout(500);
  const chk = await page.$eval("#checkNoWipConflicts", (e) => ({ cls: e.className, text: e.innerText.replace(/\s+/g, " ") }));
  check("Mixed draft: chronology check fails and says resolve before applying", chk.cls.includes("failed") && /Resolve before applying/.test(chk.text), chk.text);
  const size = await page.$eval("#checkNoMismatches", (e) => ({ cls: e.className, text: e.innerText.replace(/\s+/g, " ") }));
  check("Mixed draft: size consistency check fails independently", size.cls.includes("failed") && /differ/.test(size.text), size.text);
  const dis = await page.$eval("#btnApplyHeaderKebab", (b) => b.disabled);
  check("Mixed draft: Apply disabled", dis);
  await page.evaluate(() => { window.__calls.length = 0; });
  await page.evaluate(() => document.getElementById("btnApplyHeaderKebab").click());
  await page.waitForTimeout(300);
  const wrote = await page.evaluate(() => window.__calls.filter((c) => c.update).length);
  check("Mixed draft: no status write is attempted when the gate blocks", wrote === 0);
  await shot(page, "desktop-mixed-draft-review.png");
  // filter
  await page.click('[aria-controls="tab-batches"]');
  await page.selectOption("#bpChronologyFilter", "attention"); await page.waitForTimeout(150);
  check("Mixed draft: 'needs attention' filter shows conflict+review rows", (await rowsText(page)).length === 3);
  await ctx.close();
}
// 4. Clean draft: apply allowed; real server error surfaced
{
  const { ctx, page } = await open({ width: 1366, height: 900 }, "?mock=apply-error");
  await pickHeader(page, 36);
  await page.click('[aria-controls="tab-apply"]'); await page.waitForTimeout(500);
  const chk = await page.$eval("#checkNoWipConflicts", (e) => e.className);
  check("Clean draft: chronology check passes with valid later WIP", chk.includes("passed"));
  const dis = await page.$eval("#btnApplyHeaderKebab", (b) => b.disabled);
  check("Clean draft: Apply enabled when client checks pass", dis === false);
  await page.evaluate(() => document.getElementById("btnApplyHeaderKebab").click());
  await page.waitForTimeout(500);
  const wrote = await page.evaluate(() => window.__calls.filter((c) => c.update?.status === "applied").length);
  check("Clean draft: apply attempted (server remains the authority)", wrote === 1);
  const toast = await page.evaluate(() => document.body.innerText);
  check("Clean draft: actual server application error is surfaced", /unresolved commencement evidence/.test(toast));
  await shot(page, "desktop-server-error-surfaced.png");
  await ctx.close();
}
// 5. Fail-safe modes
for (const [m, label] of [["chrono-fail", "query failure / contract not exposed"], ["unknown-status", "unknown status"], ["null-flags", "null flags"], ["duplicate", "duplicate batch rows"]]) {
  const { ctx, page } = await open({ width: 1366, height: 900 }, `?mock=${m}`);
  await pickHeader(page, 36);
  const rows = await rowsText(page);
  check(`Fail-safe (${label}): table still renders`, rows.length >= 2, `${rows.length} rows`);
  const banner = await page.textContent("#bpChronologyBanner");
  check(`Fail-safe (${label}): banner says unavailable, not 'no conflicts'`, /could not be verified/i.test(banner) && !/No conflicts/.test(banner), banner.trim().slice(0, 140));
  await page.click('[aria-controls="tab-apply"]'); await page.waitForTimeout(500);
  const chk = await page.$eval("#checkNoWipConflicts", (e) => e.className);
  const dis = await page.$eval("#btnApplyHeaderKebab", (b) => b.disabled);
  check(`Fail-safe (${label}): check fails and Apply disabled`, chk.includes("failed") && dis);
  if (m === "chrono-fail") await shot(page, "desktop-unavailable-failsafe.png");
  await ctx.close();
}
// 6. Responsive screenshots + overflow
for (const [name, vp] of [["tablet", { width: 820, height: 1100 }], ["mobile", { width: 390, height: 844 }]]) {
  const { ctx, page } = await open(vp);
  await pickHeader(page, 35);
  // Page-level scrollWidth is dominated by pre-existing chrome (workflow tab strip, plan header): identical 847px at 390px on main.
  // Assert the chronology additions never extend beyond the viewport outside the table scroller, and the table scrolls internally.
  const stray = await page.evaluate(() => [...document.querySelectorAll("#bpChronologyBanner, #bpChronologyFilter, #bpBatchFilter, #bpBatchProductFilter")]
    .filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1).map((e) => e.id));
  const tc = await page.evaluate(() => { const t = document.querySelector("#tab-batches .table-container"); return t ? { sw: t.scrollWidth, cw: t.clientWidth, ox: getComputedStyle(t).overflowX } : null; });
  check(`${name}: chronology banner and filters fit the viewport`, stray.length === 0, stray.join(","));
  check(`${name}: table scrolls inside its container`, tc && (tc.sw <= tc.cw || /auto|scroll/.test(tc.ox)), JSON.stringify(tc));
  // Bring the Chronology column into view inside the table scroller (page-level horizontal scroll is pre-existing chrome).
  await page.evaluate(() => { window.scrollTo(0, 0); document.querySelectorAll("body, html, .tabpanel").forEach((e) => (e.scrollLeft = 0));
    const t = document.querySelector("#tab-batches .table-container"); const th = [...t.querySelectorAll("th")].find((x) => x.textContent.trim() === "Chronology");
    t.scrollLeft = th.offsetLeft - 40; t.scrollIntoView({ block: "start" }); });
  await page.waitForTimeout(150);
  await shot(page, `${name}-mixed-draft-batches.png`);
  await page.click('[aria-controls="tab-apply"]'); await page.waitForTimeout(500);
  const checkFit = await page.evaluate(() => [...document.querySelectorAll("#tab-apply .check-item")].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1).length);
  check(`${name}: Review-tab check cards fit the viewport`, checkFit === 0, String(checkFit));
  await shot(page, `${name}-mixed-draft-review.png`);
  await ctx.close();
}
await browser.close();
server.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
