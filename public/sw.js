/* /sw.js (root) */
const CACHE_NAME = "hub-cache-v397"; // PEC v6.5.0 Purchase Allocations lens + shared modal stack: both new PEC modules network-first so an installed PWA never pairs the console with a stale cached module (cache generation advanced to retire copies cached while they were cache-first); v394 was WP11 PM BOM header toolbar wraps at phone width (genuine 390px overflow fix); v393 was WP05-W506 Staff Governance personnel-confidentiality client gate (explicit projections, edit gating); v392 was Costing LOCK-P01 lock-screen CCC-edit guard (#211/#212); v391 was Costing #208 mobile Evidence-table scroll CSS; v390 was Costing UX-F1 Dashboard and compact CCC; v389 was WP-07 e-Aushadhi review UX (UX-1 to UX-10, Bundle A)

const PRECACHE = [
  // Hub shell
  "/utilities-hub/index.html",
  "/utilities-hub/auth/callback.html",

  // Admin (optional but recommended)
  "/utilities-hub/admin.html",
  "/utilities-hub/js/admin.js",

  // Shared/vendor
  "/shared/css/style.css",
  "/shared/js/platform.js",
  "/vendor/tom-select/tom-select.css",
  "/vendor/tom-select/tom-select.complete.min.js",

  // Utility pages
  "/shared/fill-planner.html",
  "/shared/stock-checker.html",
  "/shared/production-execution-queue.html",
  "/shared/js/production-execution-queue.js",
  "/shared/etl-monitor.html",
  "/shared/js/etl-control.js",

  // Icons referenced by the Hub manifest (canonical branding derived)
  "/shared/assets/branding/derived/icon-48.png",
  "/shared/assets/branding/derived/icon-72.png",
  "/shared/assets/branding/derived/icon-96.png",
  "/shared/assets/branding/derived/icon-144.png",
  "/shared/assets/branding/derived/icon-152.png",
  "/shared/assets/branding/derived/icon-192.png",
  "/shared/assets/branding/derived/icon-384.png",
  "/shared/assets/branding/derived/icon-512.png",
  "/shared/assets/branding/derived/apple-touch-icon-180.png",
  "/shared/assets/branding/derived/favicon.ico",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const results = await Promise.allSettled(
        PRECACHE.map((u) => fetch(u, { cache: "no-store" })),
      );
      await Promise.all(
        results.map((res, i) => {
          if (res.status === "fulfilled" && res.value.ok) {
            return cache.put(PRECACHE[i], res.value);
          } else {
            console.warn("[SW] Skipping missing asset:", PRECACHE[i]);
          }
        }),
      );
    })(),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.map((k) => (k !== CACHE_NAME ? caches.delete(k) : undefined)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);

  if (req.method !== "GET" || url.origin !== location.origin) return;
  if (/supabase|\/(rest|realtime|storage|auth)\b/i.test(url.href)) return;

  if (
    url.pathname === "/utilities-hub/index.html" ||
    url.pathname === "/utilities-hub/js/hub-auth.js" ||
    url.pathname === "/utilities-hub/js/admin.js"
  ) {
    event.respondWith(fetch(req));
    return;
  }

  // PRM editor scripts must not stay cache-first — step-table paint depends on
  // the current post-mutation refresh path. The Pricing Policy module is a
  // static child import of costing-suite-shell.js, so it needs the same
  // network-first (offline cache fallback) treatment (#264).
  if (
    /costing-suite-production-route/.test(url.pathname) ||
    /costing-suite-shell\.js$/.test(url.pathname) ||
    /costing-suite-readiness\.js$/.test(url.pathname) ||
    // WP08 G2-1: resolver, destination-access gate and the Control Center consumer evolve together
    // (new named exports); a stale cache-first copy of either side would break the import graph.
    /\/shared\/js\/costing-suite-recommended-ui-route\.js$/.test(url.pathname) ||
    /\/shared\/js\/costing-destination-access\.js$/.test(url.pathname) ||
    // WP08 G2-1: selection-only URL contract module shared by the four Master Data pages (child import of network-first pages).
    /\/shared\/js\/master-data-selection\.js$/.test(url.pathname) ||
    /\/shared\/js\/costing-suite-control-center\.js$/.test(url.pathname) ||
    /costing-suite-pricing-policy\.js$/.test(url.pathname) ||
    // Keep the Scheme History actor formatter in step with its network-first parent.
    /\/shared\/js\/costing-suite-scheme-audit-actor\.mjs$/.test(url.pathname) ||
    // #289: these Cost Comparison child imports must track the network-first shell
    // so installed PWAs do not keep an older RPC reader or flag contract.
    /\/shared\/js\/costing-cost-comparison-read\.js$/.test(url.pathname) ||
    /\/shared\/js\/costing-feature-flags\.js$/.test(url.pathname) ||
    /\/shared\/js\/eaushadhi-review-.*\.js$/.test(url.pathname) ||
    /\/shared\/js\/eaushadhi-.*\.js$/.test(url.pathname) ||
    /\/shared\/css\/sasv-eaushadhi-review\.css$/.test(url.pathname) ||
    /\/shared\/js\/product-recipes(?:-core|-ui|-ingredients)?\.js$/.test(url.pathname) ||
    /\/shared\/css\/sasv-product-recipes\.css$/.test(url.pathname) ||
    // WP09 G2: launcher presentation (flag-gated) modules, and the two previously cache-first scripts that import
    // them, are served network-first so an installed PWA never pairs new code with a stale cached copy.
    // (Network-first bypasses an older cached entry, so no CACHE_NAME advance is needed.)
    /\/shared\/js\/launcher-presentation(?:-contract)?\.js$/.test(url.pathname) ||
    /\/shared\/css\/launcher-presentation\.css$/.test(url.pathname) ||
    /\/shared\/js\/module-registry\.js$/.test(url.pathname) ||
    /\/utilities-hub\/js\/hub-auth\.js$/.test(url.pathname) ||
    /\/utilities-hub\/js\/admin\.js$/.test(url.pathname) ||
    // FG-BIT-UX-1: the page HTML is network-first, so its script/stylesheet must
    // be too, otherwise an installed PWA pairs new HTML with stale cached JS.
    /\/shared\/js\/fg-bulk-internal-transfer\.js$/.test(url.pathname) ||
    /\/shared\/css\/sasv-fg-bulk-internal-transfer\.css$/.test(url.pathname) ||
    // Keep the single Supabase client and its preview boot modules in step.
    /\/shared\/js\/(?:supabaseClient|inventory-preview-session|stock-purchase-explorer|mrp-material-board|canonical-inventory-preview)\.js$/.test(url.pathname) ||
    // PEC ERP: the shared module must not pair newly served HTML with stale
    // cached paging/client logic or visual styles in installed PWAs.
    // WP10: four classification masters now use governed RPCs and import two
    // shared security helpers. Treat their JS as one network-first version set.
    /\/(?:shared\/)?js\/(?:categories|subcategories|product-groups|subgroups|classification-master-access|classification-html-escape)\.js$/.test(url.pathname) ||
    /\/shared\/js\/procurement-execution-console\.js$/.test(url.pathname) ||
    /\/shared\/css\/sasv-procurement-execution-console\.css$/.test(url.pathname) ||
    // PEC v6.5.0: modules imported by the console (modal stack; Purchase Allocations core + adapter + lens).
    /\/shared\/js\/pec-modal-stack\.js$/.test(url.pathname) ||
    /\/shared\/js\/pec-purchase-allocations\.js$/.test(url.pathname) ||
    // WP08 G2-0: the four shared Master Data pages (HTML is network-first) must not pair new HTML with a stale
    // cache-first script/stylesheet. These URLs were never cached by any earlier cache generation, so no
    // CACHE_NAME advance is needed; they simply must never enter the cache-first path.
    /\/shared\/js\/(?:products|manage-rm-bom|manage-pm-bom|manage-sp-bom|master-data-platform|master-data-write-guard)\.js$/.test(url.pathname) ||
    // Fill Planner: the page script, its pure-logic module and stylesheet must track the network-first HTML, so an installed PWA
    // never pairs a new page with a stale cached copy.
    /\/shared\/js\/fill-planner(?:-core)?\.js$/.test(url.pathname) ||
    /\/shared\/css\/sasv-fill-planner\.css$/.test(url.pathname) ||
    /\/shared\/css\/(?:shared-ui|sasv-bom)\.css$/.test(url.pathname) ||
    // Permission identifier and forecast status changes: must replace any cached copy in installed apps.
    /\/shared\/js\/(?:test-method-master|lab-workflow-access-control|operations-monitor)\.js$/.test(url.pathname) ||
    // Cross-module runtime reliability: the canonical HOME binder and every
    // script changed to use it / to fix WIP Stock + Stock Checker initialisation. The page HTML is network-first,
    // so these must be too (network-first bypasses any older cache-first copy: no CACHE_NAME advance needed).
    /\/shared\/js\/(?:sasv-home-nav|sasv-home-nav-early|external-reviewer-workflow-entry|wip-stock|wip-stock-reviewer-entry|view-logs-reviewer-entry|log-view|stock-checker|bmr-card-not-initiated|bottled-stock|fg-bulk-stock|production-execution-queue|manage-category-map|rm-seasonal-overlay)\.js$/.test(url.pathname)
  ) {
    event.respondWith(
      (async () => {
        try {
          const fresh = await fetch(req, { cache: "no-store" });
          if (fresh && fresh.ok) {
            const cache = await caches.open(CACHE_NAME);
            cache.put(req, fresh.clone());
          }
          return fresh;
        } catch {
          const hit = await caches.match(req);
          return hit || fetch(req);
        }
      })(),
    );
    return;
  }

  // Ensure forecast-console gets the freshest copy on first load to avoid
  // stale cached JS causing DOM-race errors. Use network-first for this file.
  if (url.pathname === "/shared/js/forecast-console.js") {
    event.respondWith(
      (async () => {
        try {
          const fresh = await fetch(req);
          if (fresh && fresh.ok) {
            const cache = await caches.open(CACHE_NAME);
            cache.put(req, fresh.clone());
          }
          return fresh;
        } catch {
          const hit = await caches.match(req);
          return hit || fetch(req);
        }
      })(),
    );
    return;
  }

  // Navigations → network-first, fallback to correct hub path (NO /public)
  if (
    req.mode === "navigate" ||
    req.headers.get("accept")?.includes("text/html")
  ) {
    event.respondWith(
      (async () => {
        try {
          const fresh = await fetch(req);
          const cache = await caches.open(CACHE_NAME);
          cache.put(req, fresh.clone());
          return fresh;
        } catch {
          return (
            (await caches.match(req)) ||
            (await caches.match("/utilities-hub/index.html"))
          );
        }
      })(),
    );
    return;
  }

  // Static → cache-first
  event.respondWith(
    (async () => {
      const hit = await caches.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (
        /\.(css|js|png|jpe?g|svg|webp|ico|woff2?)$/i.test(url.pathname) &&
        res.ok
      ) {
        const cache = await caches.open(CACHE_NAME);
        cache.put(req, res.clone());
      }
      return res;
    })(),
  );
});
/* ------------------------------------------------------------------ */
/* Sign-in handoff: wake/focus PWA after magic-link callback          */
/* ------------------------------------------------------------------ */
self.addEventListener("message", (event) => {
  if (event?.data?.type !== "signed-in") return;

  const hubUrl = "/utilities-hub/";
  event.waitUntil(
    (async () => {
      const clients = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });

      let found = false;
      for (const client of clients) {
        if (client.url.includes("/utilities-hub/")) {
          // tell the page it can re-render using the new session
          client.postMessage({ type: "signed-in" });

          try {
            await client.navigate(hubUrl);
          } catch (err) {
            // navigation may be disallowed in some contexts — safe to ignore
            console.debug("[SW] client.navigate failed:", err);
          }

          try {
            await client.focus();
          } catch (err) {
            // focusing can fail on backgrounded tabs — safe to ignore
            console.debug("[SW] client.focus failed:", err);
          }

          found = true;
        }
      }

      if (!found) {
        try {
          await self.clients.openWindow(hubUrl);
        } catch (err) {
          console.warn("[SW] openWindow failed:", err);
        }
      }
    })(),
  );
});
