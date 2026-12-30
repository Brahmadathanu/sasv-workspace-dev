// Supply Overrides Apply / Reapply / Undo — browser acceptance against a MOCKED Supabase client.
// No network, production accounts or data. The page, shared modules and CSS are the real repository files; the Supabase
// client is replaced by a small in-memory server with made-up products, and Luxon by a stub.
// Usage: node scripts/supply-overrides-apply-browser.mjs [--shots <dir>]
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

const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json" };
const server = http.createServer((req, res) => {
  const f = path.join(root, decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": MIME[path.extname(f)] || "application/octet-stream" });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

// Two plans: 23 for January 2027 (draft), 22 for December 2026 (applied). Set __next to script the next Apply/Undo answer.
const FIXTURE = `
const stamp = () => "2026-12-30T00:00:" + String(++tick).padStart(2, "0") + "Z";
let tick = 0;
const db = window.__db = {
  manual_plan_sets: [
    { id: 23, title: "Fixture plan January", status: "draft", created_at: "2026-12-20", updated_at: stamp() },
    { id: 22, title: "Fixture plan December", status: "applied", created_at: "2026-11-20", updated_at: stamp() },
  ],
  manual_plan_lines: [{ id: 1, set_id: 23, product_id: 1, month_start: "2027-01-01", proposed_qty: 50 }, { id: 2, set_id: 22, product_id: 1, month_start: "2026-12-01", proposed_qty: 10 }],
  production_qty_overrides: [{ product_id: 9, month_start: "2026-12-01", delta_units: 5, reason: "Manual set #22 <img src=x onerror=window.__xss=1>", is_active: true, v_product_details: { product_name: "December product", uom_base: "L" } }],
  v_product_details: [], v_supply_recon: [], v_manual_plan_lines_enriched: [],
};
window.__calls = []; window.__next = null; window.__offline = false;
const apply = (id) => {
  const s = db.manual_plan_sets.find((x) => x.id === id); s.status = "applied"; s.updated_at = stamp();
  db.production_qty_overrides = db.production_qty_overrides.filter((o) => !o.reason.startsWith("Manual set #" + id));
  db.production_qty_overrides.push({ product_id: 1, month_start: "2027-01-01", delta_units: -7, reason: "Manual set #" + id, is_active: true, v_product_details: { product_name: "January product", uom_base: "kg" } });
  return { data: [{ inserted_count: 1, updated_count: 0, deactivated_count: 0 }], error: null, status: 200 };
};
const undo = (id) => {
  const s = db.manual_plan_sets.find((x) => x.id === id); s.status = "draft"; s.updated_at = stamp();
  const n = db.production_qty_overrides.length;
  db.production_qty_overrides = db.production_qty_overrides.filter((o) => !o.reason.startsWith("Manual set #" + id));
  return { data: n - db.production_qty_overrides.length, error: null, status: 200 };
};
const lost = { data: null, error: { message: "TypeError: Failed to fetch", code: "", details: "", hint: "" }, status: 0 };
async function rpc(name, args) {
  window.__calls.push({ rpc: name, args });
  const run = name === "apply_manual_plan_set" ? () => apply(args.p_set_id) : name === "rollback_manual_plan_apply" ? () => undo(args.p_set_id) : () => ({ data: null, error: null, status: 200 });
  const next = window.__next; window.__next = null;
  await new Promise((r) => setTimeout(r, next?.wait ?? 60));
  if (next?.error) return { data: null, error: next.error, status: next.status ?? 400 };
  if (next?.lost) { if (next.lost === "after") run(); if (next.offline) window.__offline = true; return lost; }
  return run();
}
function from(table) {
  let single = false, write = null, order = null, range = null; const f = [];
  const b = new Proxy({}, { get(_, k) {
    if (k === "then") return (res, rej) => Promise.resolve().then(() => {
      if (write) { window.__calls.push({ table, write }); return { data: null, error: null, status: 204 }; }
      if (window.__offline) return lost;
      let rows = (db[table] || []).filter((r) => f.every((t) => t(r)));
      if (order) rows = rows.slice().sort((x, y) => (x[order.k] < y[order.k] ? -1 : 1) * (order.asc ? 1 : -1));
      const count = rows.length;
      if (range) rows = rows.slice(range[0], range[1] + 1);
      if (single) return { data: rows[0] ?? null, error: null, count, status: 200 };
      return { data: rows.map((r) => ({ ...r })), error: null, count, status: 200 };
    }).then(res, rej);
    return (...a) => {
      if (k === "eq") f.push((r) => String(r[a[0]]) === String(a[1]));
      if (k === "gte") f.push((r) => r[a[0]] >= a[1]);
      if (k === "lte") f.push((r) => r[a[0]] <= a[1]);
      if (k === "lt") f.push((r) => r[a[0]] < a[1]);
      if (k === "order" && !order) order = { k: a[0], asc: a[1]?.ascending !== false };
      if (k === "range") range = a;
      if (k === "single" || k === "maybeSingle") single = true;
      if (["insert", "update", "upsert", "delete"].includes(k)) write = { op: k, value: a[0] };
      return b;
    };
  } });
  return b;
}
export const supabase = { from, rpc, auth: {
  getUser: async () => ({ data: { user: { id: "u1", email: "fixture@example.invalid" } }, error: null }),
  getSession: async () => ({ data: { session: { user: { id: "u1" } } } }),
  onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) } };
export default supabase;
`;
const LUXON = `export const DateTime = { fromISO: (s) => ({ isValid: true, toFormat: () => s.slice(0, 7), setZone() { return this; } }), now: () => DateTime.fromISO(new Date().toISOString()) };`;

let failed = 0, passed = 0;
const check = (name, ok, detail = "") => { ok ? passed++ : failed++; console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : "  — " + detail}`); };

const browser = await chromium.launch();
async function scenario(name, plan, fn, viewport = { width: 1366, height: 900 }) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  // Later routes win: block everything that is not local, then replace the two modules.
  await page.route((u) => u.hostname !== "127.0.0.1", (r) => r.abort());
  await page.route(/luxon/, (r) => r.fulfill({ contentType: "text/javascript", headers: { "access-control-allow-origin": "*" }, body: LUXON }));
  await page.route(/supabaseClient\.js/, (r) => r.fulfill({ contentType: "text/javascript", body: FIXTURE }));
  const p = {
    page,
    status: () => page.textContent("#planStatusBadge").then((t) => t.trim()),
    line: () => page.$eval("#planOperationStatus", (e) => ({ text: e.textContent, tone: e.dataset.tone, hidden: e.hidden })),
    next: (v) => page.evaluate((x) => { window.__next = x; }, v),
    calls: () => page.evaluate(() => window.__calls.map((c) => c.rpc || `${c.write.op} ${c.table}`)),
    overrides: () => page.$$eval("#aoTable tbody tr", (r) => r.map((t) => t.textContent.replace(/\s+/g, " ").trim())),
    async go(kind) {
      const ids = kind === "undo" ? ["#btnUnifiedUndo", "#undoOkBtn"] : ["#btnUnifiedApply", "#applyConfirmConfirmBtn"];
      await page.click(ids[0]); await page.click(ids[1]);
    },
    done: () => page.waitForFunction(() => { const e = document.getElementById("planOperationStatus"); return !e.hidden && e.dataset.tone !== "info" && !document.querySelector("[aria-busy=true]"); }),
    async shot(file) { if (shotsDir) await page.screenshot({ path: path.join(shotsDir, file) }); },
  };
  try {
    await page.goto(`${base}/supply-overrides.html`);
    await page.waitForSelector(`#selPlanHeader option[value="${plan}"]`, { state: "attached" });
    await page.selectOption("#selPlanHeader", String(plan));
    await page.click("#tab-reconcile-btn");
    await page.waitForTimeout(150);
    await fn(p, (n, ok, d) => check(`${name}: ${n}`, ok, d));
  } catch (e) { check(`${name}: runs to the end`, false, String(e).slice(0, 300)); }
  check(`${name}: no page errors`, errors.length === 0, errors.join("; "));
  await ctx.close();
}

const scenarios = [
  () => scenario("First apply", 23, async (p, ok) => {
    ok("starts as draft", (await p.status()) === "draft");
    await p.next({ wait: 700 });
    await p.page.click("#btnUnifiedApply");
    const ask = await p.page.textContent("#applyConfirmMessage");
    ok("the question states the plan rule", /replace the system quantity/.test(ask) && /not in the plan keep the system quantity/.test(ask));
    await p.shot("apply-confirm.png");
    await p.page.click("#applyConfirmConfirmBtn");
    await p.page.waitForSelector("#btnUnifiedApply[aria-busy=true]");
    const busy = await p.page.evaluate(() => ({ label: document.getElementById("btnUnifiedApply").textContent, off: ["btnUnifiedApply", "btnUnifiedUndo", "selPlanHeader", "planRenameBtn", "planDeleteBtn", "planCreateBtn"].filter((i) => document.getElementById(i).disabled) }));
    ok("shows progress and locks the plan while running", busy.label === "Applying…" && busy.off.length === 6, JSON.stringify(busy));
    ok("processing text is shown", /Applying the plan/.test((await p.line()).text));
    await p.shot("apply-running.png");
    await p.page.evaluate(() => { for (let i = 0; i < 5; i++) { document.getElementById("btnUnifiedApply").dispatchEvent(new MouseEvent("click")); document.getElementById("btnUnifiedUndo").dispatchEvent(new MouseEvent("click")); } });
    ok("clicks while running open no dialog", !(await p.page.$("dialog[open]")));
    await p.done();
    const line = await p.line();
    ok("reports the server's counts", line.tone === "ok" && line.text === "Plan applied. Overrides: 1 added.", line.text);
    ok("one request, no separate undo, override step or status write", JSON.stringify(await p.calls()) === '["apply_manual_plan_set"]', JSON.stringify(await p.calls()));
    ok("status shows applied", (await p.status()) === "applied");
    const rows = await p.overrides();
    ok("Active Overrides shows this plan's month only", rows.length === 1 && rows[0].includes("January product"), rows.join(" / "));
    ok("buttons work again", await p.page.isEnabled("#btnUnifiedApply") && (await p.page.textContent("#btnUnifiedApply")).trim() === "Apply as Supply Overrides" && await p.page.isEnabled("#planDeleteBtn"));
    await p.shot("apply-success.png");
    await p.page.selectOption("#selPlanHeader", "22");
    ok("changing the plan clears the old result", (await p.line()).hidden);
  }),
  () => scenario("Reapply", 22, async (p, ok) => {
    for (let i = 0; i < 2; i++) { await p.page.click("#btnUnifiedApply"); await p.page.click("#applyConfirmCancelBtn"); }
    ok("cancel sends nothing", (await p.calls()).length === 0);
    await p.next({ error: { code: "57014", message: "canceling statement due to statement timeout" }, status: 500 });
    await p.go("apply"); await p.done();
    const line = await p.line();
    ok("timeout is explained", line.tone === "err" && /Plan not applied\. The server took too long.*Nothing was changed/.test(line.text), line.text);
    ok("failed reapply sends no undo; earlier overrides stay", JSON.stringify(await p.calls()) === '["apply_manual_plan_set"]' && (await p.overrides()).length === 1);
    ok("status still applied", (await p.status()) === "applied");
    ok("override reason cannot run as page code", !(await p.page.evaluate(() => window.__xss)));
    await p.shot("apply-timeout.png");
    await p.go("apply"); await p.done();
    ok("second attempt succeeds with one more request", (await p.line()).tone === "ok" && (await p.calls()).length === 2, (await p.line()).text);
  }),
  () => scenario("Undo", 22, async (p, ok) => {
    await p.next({ wait: 300 });
    await p.go("undo");
    await p.page.waitForSelector("#btnUnifiedUndo[aria-busy=true]");
    ok("shows progress", (await p.page.textContent("#btnUnifiedUndo")) === "Undoing…");
    await p.done();
    ok("reports the count", (await p.line()).text === "Undo complete. 1 override removed; the plan is back to draft.", (await p.line()).text);
    ok("status and Active Overrides follow", (await p.status()) === "draft" && (await p.overrides()).length === 0);
    ok("one request", JSON.stringify(await p.calls()) === '["rollback_manual_plan_apply"]');
    await p.next({ error: { code: "42501", message: "x" }, status: 403 });
    await p.go("undo"); await p.done();
    ok("a failed undo is an error", /^Undo not completed\. You need Edit permission/.test((await p.line()).text), (await p.line()).text);
  }),
  () => scenario("Refusals", 23, async (p, ok) => {
    for (const [error, want] of [
      [{ code: "42501", message: "You need Edit permission" }, /need Edit permission/],
      [{ code: "22023", message: "This plan has no lines to apply." }, /no lines to apply\. Nothing was changed/],
      [{ code: "XX000", message: "SECRET internals" }, /quote error XX000/],
    ]) {
      await p.next({ error }); await p.go("apply"); await p.done();
      const line = await p.line();
      ok(`${error.code} explained`, line.tone === "err" && want.test(line.text) && !/SECRET/.test(line.text), line.text);
      ok(`${error.code} leaves the plan draft and writes nothing`, (await p.status()) === "draft" && !(await p.calls()).some((c) => /update|insert|rollback/.test(c)));
    }
  }),
  () => scenario("Lost connection", 23, async (p, ok) => {
    await p.next({ lost: "before" }); await p.go("apply"); await p.done();
    ok("not applied: says no change so far", (await p.line()).tone === "err" && /no change so far/.test((await p.line()).text), (await p.line()).text);
    await p.next({ lost: "after" }); await p.go("apply"); await p.done();
    ok("applied behind the lost answer: reported as applied", (await p.line()).tone === "ok" && (await p.status()) === "applied", (await p.line()).text);
    await p.next({ lost: "after", offline: true }); await p.go("undo"); await p.done();
    ok("still offline: result not claimed", (await p.line()).tone === "err" && /could not be checked/.test((await p.line()).text), (await p.line()).text);
    ok("still offline: the selected plan is kept", (await p.page.inputValue("#selPlanHeader")) === "23");
  }),
  () => scenario("Narrow window", 22, async (p, ok) => {
    await p.next({ error: { code: "57014", message: "x" }, status: 500 }); await p.go("apply"); await p.done();
    const box = await p.page.$eval("#planOperationStatus", (e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, w: innerWidth }; });
    ok("message fits", box.l >= 0 && box.r <= box.w, JSON.stringify(box));
    await p.shot("apply-timeout-narrow.png");
  }, { width: 420, height: 800 }),
];
await Promise.all(scenarios.map((run) => run()));
await browser.close();
server.close();
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
