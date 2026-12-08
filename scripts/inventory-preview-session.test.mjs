import assert from "node:assert/strict";
import test from "node:test";
import {
  clearPreviewReturn,
  createInventoryPreviewFetch,
  createInventoryPreviewSession,
  inventoryPreviewPath,
  previewReturnPath,
} from "../public/shared/js/inventory-preview-session.js";

const origin = "https://preview.test";
const restOrigin = "https://data.test";
const path = "/shared/stock-purchase-explorer.html?inventoryPreview=canonical&item=42";
const rest = restOrigin + "/rest/v1/rpc/inv_explorer_overview_canonical_preview";
const signedIn = (token, expires_at = Date.now() / 1000 + 3600) => ({
  data: { session: { access_token: token, expires_at, user: { id: "test-user" } } },
});

function setup(auth) {
  const navigations = [];
  const requests = [];
  const url = new URL(path, origin);
  const location = {
    origin,
    pathname: url.pathname,
    search: url.search,
    replace: (next) => navigations.push(next),
  };
  const requireSession = createInventoryPreviewSession(auth, location);
  const request = createInventoryPreviewFetch({
    restOrigin,
    requireSession,
    fetch: async (input, init) => {
      requests.push([input, init]);
      return new Response(null, { status: 204 });
    },
  });
  return { request, navigations, requests };
}

test("direct navigation holds all protected traffic and carries the intended route", async () => {
  const browser = setup({ getSession: async () => ({ data: { session: null } }) });
  const responses = await Promise.all([browser.request(rest), browser.request(rest)]);
  assert.deepEqual(responses.map((r) => r.status), [401, 401]);
  assert.equal(browser.requests.length, 0);
  assert.deepEqual(browser.navigations, ["/utilities-hub/?returnTo=" + encodeURIComponent(path)]);
});

test("protected HTTP waits for restoration and sends the restored bearer", async () => {
  let finish;
  const browser = setup({ getSession: () => new Promise((resolve) => { finish = resolve; }) });
  const pending = browser.request(rest, { headers: { Authorization: "Bearer anon", apikey: "test-key" } });
  assert.equal(browser.requests.length, 0);
  finish(signedIn("restored"));
  assert.equal((await pending).status, 204);
  assert.equal(browser.requests[0][1].headers.get("authorization"), "Bearer restored");
  assert.equal(browser.requests[0][1].headers.get("apikey"), "test-key");
});

test("expired tokens refresh once during concurrent requests, while Auth transport remains available", async () => {
  let refreshed = 0;
  const browser = setup({
    getSession: async () => signedIn("expired", 1),
    refreshSession: async () => { refreshed++; return signedIn("renewed"); },
  });
  await Promise.all([browser.request(rest), browser.request(rest), browser.request(restOrigin + "/auth/v1/token")]);
  assert.equal(refreshed, 1);
  const protectedRequests = browser.requests.filter(([input]) => input === rest);
  assert.equal(protectedRequests.length, 2);
  assert.ok(protectedRequests.every(([, req]) => req.headers.get("authorization") === "Bearer renewed"));
});

test("missing refresh token redirects, while a temporary Auth outage allows retry", async () => {
  const expired = setup({
    getSession: async () => signedIn("expired", 1),
    refreshSession: async () => ({ error: { code: "refresh_token_not_found" } }),
  });
  assert.equal((await expired.request(rest)).status, 401);
  assert.equal(expired.navigations.length, 1);
  const offline = setup({ getSession: async () => ({ error: { status: 503 } }) });
  assert.equal((await offline.request(rest)).status, 503);
  assert.equal(offline.navigations.length, 0);
  assert.equal(offline.requests.length, 0);
});

test("Hub and same-tab auth callback retain only allowed same-origin preview destinations", () => {
  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key),
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
  const hub = new URL("/utilities-hub/?returnTo=" + encodeURIComponent(path), origin);
  const callback = new URL("/utilities-hub/auth/callback.html", origin);
  for (const entry of ["stock-purchase-explorer", "procurement-execution-console", "mrp-material-board"]) {
    const pretty = "/shared/" + entry + "?inventoryPreview=canonical";
    assert.equal(inventoryPreviewPath(pretty, origin), pretty);
  }
  assert.equal(previewReturnPath(hub, storage), path);
  assert.equal(previewReturnPath(callback, storage), path);
  clearPreviewReturn(storage);
  assert.equal(previewReturnPath(callback, storage), null);
  for (const unsafe of ["//other.test" + path, "/\\other.test" + path,
    "https://other.test" + path, "/shared/stock-purchase-explorer.html?inventoryPreview=legacy", "/shared/procurement-execution-console.html", "/utilities-hub/?inventoryPreview=canonical"]) {
    assert.equal(inventoryPreviewPath(unsafe, origin), null);
  }
});
