/**
 * e-Aushadhi client: Electron compatibility (run AFTER the PWA acceptance).
 * Launches the real Electron app unpackaged (`electron .`, updater inactive) with a throw-away user-data dir and a random loopback
 * port, then opens the e-Aushadhi page inside it with the same mocked-network harness as the PWA test.
 *   EAUSHADHI_ELECTRON_APP   optional: path to an unpacked app dir/executable to test instead (e.g. dist-.../linux-unpacked/<name>)
 * No sign-in, no production request, no portal browser launch, no worker action: the worker bridge is only checked for presence.
 */
import fs from "node:fs";
import os from "node:os";
import net from "node:net";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { attachMocks } from "./eaushadhi-client-browser-harness.mjs";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { _electron } = require("playwright-core");
let passed = 0;
const failures = [];
const check = (cond, name, detail = "") => {
  if (cond) passed += 1;
  else {
    failures.push(`${name}${detail ? ` -- ${detail}` : ""}`);
    console.error("FAIL", name, detail);
  }
};
const freePort = () => new Promise((res) => { const s = net.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); }); });

const port = await freePort();
const userData = fs.mkdtempSync(path.join(os.tmpdir(), "sasv-ea-electron-"));
const env = { ...process.env, SASV_STATIC_PORT: String(port), NODE_ENV: "production" };
delete env.ELECTRON_RUN_AS_NODE;
const packaged = process.env.EAUSHADHI_ELECTRON_APP;
const launchOpts = packaged
  ? { executablePath: packaged, args: [`--user-data-dir=${userData}`, "--no-sandbox"], env, timeout: 90000 }
  : { args: [".", `--user-data-dir=${userData}`, "--no-sandbox"], cwd: root, env, timeout: 90000 };
const app = await _electron.launch(launchOpts);
try {
  const info = await app.evaluate(({ app: a }) => ({ electron: process.versions.electron, packaged: a.isPackaged }));
  check(Boolean(info.electron), "Electron runtime boots", JSON.stringify(info));
  const win = await app.firstWindow({ timeout: 90000 });
  await win.waitForLoadState("load");
  const origin = new URL(win.url()).origin;
  check(/^http:\/\/localhost:\d+$/.test(origin), "app serves from its loopback static server", origin);
  const m = await attachMocks(win, origin, {});
  const bridge = await win.evaluate(() => ({ worker: typeof window.eaushadhiWorker, api: Object.keys(window).filter((k) => /eaushadhi/i.test(k)), leak: `${typeof window.require}/${typeof window.process}` }));
  check(bridge.leak === "undefined/undefined", "context isolation keeps Node globals out of the page", bridge.leak);
  await win.goto(`${origin}/public/shared/e-aushadhi-review-control.html`, { waitUntil: "load" });
  try { await win.waitForSelector("#programmeView .eap-view .eap-insights", { timeout: 20000 }); } catch (e) { console.error("DEBUG", win.url(), JSON.stringify(m.consoleErrors), JSON.stringify(m.blocked), m.calls.map((c) => c.name).join(","), (await win.evaluate(() => document.body.className + " | " + (document.getElementById("programmeView")?.innerHTML || "").slice(0, 200)))); throw e; }
  { const ov = await win.innerText("#programmeView"); check(/931/.test(ov) && /licensed products/i.test(ov), "programme overview renders inside Electron", ov.replace(/\s+/g, " ").slice(0, 160)); }
  const nav = await win.evaluate(() => ({ rail: getComputedStyle(document.getElementById("eaRail")).display !== "none", items: document.querySelectorAll("#eaRailList .eap-rail-item").length, ow: document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1 }));
  check(nav.items === 8, "the eight sections (Overview, Licensed Products, Documents, Reference Books, Diseases & Actions, Product List, Portal wording, Activity) are in the navigation", String(nav.items));
  check(nav.ow, "no page-level horizontal overflow in the Electron window");
  const workerUi = await win.evaluate(() => ({ trigger: !!document.getElementById("btnWorkerMenuTrigger"), status: document.getElementById("workerBrowserStatus")?.textContent || "" }));
  check(workerUi.trigger, "portal browser toolbar is still present", JSON.stringify(workerUi));
  await win.click('#eaRailList [data-nav="products"]');
  await win.waitForSelector(".eap-table--products");
  await win.fill("#eapSearch", "Proprietary 10");
  await win.waitForSelector('[data-open-product="10"]');
  await win.click('[data-open-product="10"]');
  await win.waitForSelector("#eapHeaderStatus .eap-badge");
  const statusText = await win.innerText("#eapWsStatus");
  check(/Ready does not mean entered/.test(statusText), "stage matrix separates ready from authorised");
  const bridgeNow = await win.evaluate(() => ({ getStatus: typeof window.eaushadhiWorkerAPI?.getStatus, ua: navigator.userAgent.includes("Electron"), status: document.getElementById("workerBrowserStatus")?.textContent }));
  console.log("worker bridge:", JSON.stringify(bridgeNow));
  check(!/This web version shows status only/.test(statusText), "inside Electron the page no longer says portal entry is unavailable in this version");
  await win.click("#wf-tab-evidence");
  await win.waitForSelector('[data-testid="documents"]');
  check(true, "Documents tab renders inside Electron");
  await win.click("#backToQueueBtn");
  await win.waitForSelector(".eap-table--products");
  check(true, "Back returns to the licensed products list inside Electron");
  check(m.blocked.length === 0, "no external request attempted", m.blocked.join(" "));
  check(m.consoleErrors.length === 0, "no console errors", m.consoleErrors.join(" | "));
  check(!m.calls.some((c) => /execute|submit|live|probe|authorize/i.test(c.name)), "no execution, probe or authorisation RPC was called");
  const workerCalls = m.calls.filter((c) => /worker|portal_run|portal-run/i.test(c.name));
  check(workerCalls.length === 0, "the portal worker was never started or called", JSON.stringify(workerCalls));
  if (process.env.EAUSHADHI_SHOTS) await win.screenshot({ path: path.join(process.env.EAUSHADHI_SHOTS, "electron-programme-list.png") });
} finally {
  await app.close().catch(() => {});
  fs.rmSync(userData, { recursive: true, force: true });
}
console.log(`\neaushadhi-client-electron-compat-smoke: ${passed} checks passed, ${failures.length} failed (${packaged ? "packaged runtime " + packaged : "dev runtime electron ."})`);
if (failures.length) {
  for (const f of failures) console.error(" -", f);
  process.exit(1);
}
