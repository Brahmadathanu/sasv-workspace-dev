// Electron integration (MOCKED Supabase): launches the real unpackaged app, so the shared route is served by Electron's own
// loopback static server (pages live under /public/ there). Verifies the same module file renders and calculates in Electron.
// Not an authenticated acceptance: no sign-in and no hosted calls (the Supabase module is replaced by a stub).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import net from "node:net";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { SUPABASE_STUB, initScript, baseCfg } from "./harness.mjs";
import { PLAN_240 } from "./fixtures.mjs";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
let _electron = null;
try { _electron = require("playwright-core")._electron; } catch { /* optional */ }
const binaryReady = fs.existsSync(path.join(root, "node_modules/electron/path.txt"));
const skip = !_electron || !binaryReady ? "Electron binary or playwright-core unavailable" : false;
const freePort = () => new Promise((res) => { const s = net.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); }); });

test("Electron serves and runs the shared Fill Planner route end to end (mocked server)", { skip, timeout: 180000 }, async () => {
  const port = await freePort();
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), "sasv-fp-electron-"));
  const env = { ...process.env, SASV_STATIC_PORT: String(port), NODE_ENV: "production" };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await _electron.launch({ args: [".", `--user-data-dir=${userData}`], cwd: root, env, timeout: 90000 });
  try {
    const win = await app.firstWindow({ timeout: 90000 });
    await win.waitForURL(/login\.html/, { timeout: 90000 });
    const errors = [];
    win.on("pageerror", (e) => errors.push(String(e)));
    await win.route("https://esm.sh/**", (r) => r.fulfill({ contentType: "text/javascript", body: SUPABASE_STUB }));
    await win.addInitScript(initScript(baseCfg()));
    await win.goto(`http://localhost:${port}/public/shared/fill-planner.html`);
    await win.waitForSelector("#fp-main:not([hidden])", { timeout: 30000 });
    // assets resolved through Electron's static server with the versioned URLs
    const assets = await win.evaluate(() => performance.getEntriesByType("resource").map((e) => e.name).filter((n) => /fill-planner/.test(n)));
    assert.ok(assets.some((n) => /fill-planner\.js\?v=/.test(n)) && assets.some((n) => /fill-planner-core\.js\?v=/.test(n)) && assets.some((n) => /sasv-fill-planner\.css\?v=/.test(n)), assets.join(", "));
    await win.evaluate((plan) => window.__fp.setRpc("calc_fill_plan", `async () => ({ data: ${JSON.stringify(plan)}, error: null })`), PLAN_240());
    await win.evaluate(() => { const s = document.getElementById("fp-product"); s.value = "247"; s.dispatchEvent(new Event("change", { bubbles: true })); });
    await win.waitForSelector("#fp-metrics-body tr.fp-m", { state: "attached" });
    await win.fill("#fp-bulk", "240");
    await win.click("#fp-run");
    await win.waitForSelector("#fp-result:not([hidden])");
    assert.match((await win.locator("#fp-recon").innerText()).replace(/\s+/g, " "), /Utilised 239\.967 kg/);
    assert.equal(await win.locator("#fp-mask").isVisible(), false);
    assert.ok(win.url().includes("fill-planner.html"), "the window stayed on the module");
    assert.deepEqual(errors, []);
  } finally {
    try { await app.close(); } catch { /* ignore */ }
    try { fs.rmSync(userData, { recursive: true, force: true }); } catch { /* ignore */ }
  }
});
