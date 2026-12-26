// PWA loading and offline compatibility of the Production Execution Queue after it gained a new child module (peq-gate-state.js).
// Runs the REAL public/sw.js (unchanged, protected) in a sandbox with an in-memory Cache Storage and a controllable network.
// Run: node --test scripts/periodic-reporting/client/peq-pwa.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = new URL("../../../", import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, root), "utf8");
const ORIGIN = "https://hub.test", TOKEN = "20261226-pr35";
const PEQ = "/shared/js/production-execution-queue.js", GATE = (t) => `/shared/js/peq-gate-state.js?v=${t}`;

function sandbox() {
  const stores = new Map(); // cache name -> Map(url -> body)
  const net = { online: true, served: { [PEQ]: "peq@1", [GATE(TOKEN)]: "gate@1" }, hits: [] };
  const listeners = {};
  const caches = {
    open: async (n) => { if (!stores.has(n)) stores.set(n, new Map()); const m = stores.get(n); return { put: async (req, res) => { m.set(req.url || req, await res.text()); }, addAll: async () => {}, keys: async () => [...m.keys()].map((url) => ({ url })) }; },
    match: async (req) => { const u = req.url || req; for (const m of stores.values()) if (m.has(u)) return mkRes(m.get(u)); return undefined; },
    keys: async () => [...stores.keys()], delete: async (k) => stores.delete(k),
  };
  const mkRes = (body) => ({ ok: true, status: 200, _b: body, text: async () => body, clone() { return this; } });
  const fetch = async (req) => {
    const u = typeof req === "string" ? req : req.url, path = u.replace(ORIGIN, "");
    net.hits.push(path);
    if (!net.online) throw new TypeError("Failed to fetch");
    if (!(path in net.served)) return { ok: false, status: 404, text: async () => "", clone() { return this; } };
    return mkRes(net.served[path]);
  };
  const ctx = vm.createContext({ self: { addEventListener: (t, f) => { listeners[t] = f; }, skipWaiting() {}, clients: { claim: async () => {}, matchAll: async () => [] }, location: { origin: ORIGIN } }, caches, fetch, location: { origin: ORIGIN }, URL, console: { warn() {}, log() {}, error() {} }, Promise, setTimeout });
  vm.runInContext(read("public/sw.js"), ctx);
  const request = async (path) => {
    let resp; const event = { request: { method: "GET", url: ORIGIN + path, mode: "cors", headers: { get: () => "" } }, respondWith: (p) => { resp = p; }, waitUntil() {} };
    listeners.fetch(event);
    if (!resp) return { handled: false };
    try { const r = await resp; return { handled: true, ok: r.ok, body: await r.text() }; } catch (e) { return { handled: true, ok: false, error: String(e.message || e) }; }
  };
  return { net, request, stores };
}

test("the protected service worker is unchanged and the queue module is network-first while its child module is cache-first", () => {
  const diff = execFileSync("git", ["diff", "--name-only", "origin/main", "--", "public/sw.js"], { cwd: fileURLToPath(new URL(".", root)) }).toString().trim();
  assert.equal(diff, "", "public/sw.js is protected and not edited");
  const sw = read("public/sw.js");
  assert.match(sw, /\|production-execution-queue\|/, "the queue module is in the network-first list");
  assert.doesNotMatch(sw, /peq-gate-state/, "the new child module is not in the worker's lists, so it takes the generic path");
});

test("the queue page imports its child module with the release token, so a new release can never pair with a stale cache-first copy", () => {
  const src = read("public/shared/js/production-execution-queue.js");
  assert.match(src, new RegExp(`from "\\./peq-gate-state\\.js\\?v=${TOKEN}"`));
  assert.doesNotMatch(src, /from "\.\/peq-gate-state\.js"/);
});

test("online first load caches both modules; offline the installed PWA still opens the queue with the same pair", async () => {
  const sb = sandbox();
  assert.equal((await sb.request(PEQ)).body, "peq@1"); assert.equal((await sb.request(GATE(TOKEN))).body, "gate@1");
  sb.net.online = false;
  const peq = await sb.request(PEQ), gate = await sb.request(GATE(TOKEN));
  assert.deepEqual([peq.ok, peq.body, gate.ok, gate.body], [true, "peq@1", true, "gate@1"], "both served from the cache while offline");
});

test("a new release while online: the queue module is fetched fresh and the child is fetched under its new URL, never the stale cached copy", async () => {
  const sb = sandbox();
  await sb.request(PEQ); await sb.request(GATE(TOKEN));
  sb.net.served[PEQ] = "peq@2"; sb.net.served[GATE("20261219-pr14")] = "gate@2";
  assert.equal((await sb.request(PEQ)).body, "peq@2", "network-first");
  assert.equal((await sb.request(GATE("20261219-pr14"))).body, "gate@2", "a new token is a new URL: fetched, not served from the old entry");
});

test("a release whose child module was never cached, opened offline, fails cleanly (a network error), not with mixed versions", async () => {
  const sb = sandbox();
  await sb.request(PEQ); await sb.request(GATE(TOKEN));
  sb.net.served[PEQ] = "peq@2"; await sb.request(PEQ); // the new queue module reached the cache online
  sb.net.online = false;
  const old = await sb.request(GATE(TOKEN));
  assert.equal(old.body, "gate@1", "the old pair stays internally consistent offline");
  const next = await sb.request(GATE("20261219-pr14"));
  assert.equal(next.ok, false); assert.match(String(next.error), /Failed to fetch/);
});
