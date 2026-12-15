# Fill Planner — client modernisation (G3/G4 local package)

**Date:** 2026-12-15 · **Branch:** `claude/fill-planner-client-modernisation` (from origin/main `00e36815`, server PR #620) · **Status:** local only — not pushed, no PR, no release. Awaiting owner local acceptance.

## Changed files
| File | Change |
|---|---|
| `public/shared/fill-planner.html` | Rebuilt in place (same route, same service-worker registration). Product/bulk → pack sizes + urgent orders → Calculate → Fill plan → Workings. Page mask. Asset URLs carry `?v=20261215-fp1`. |
| `public/shared/js/fill-planner.js` | Rewritten controller: access guard, one `calc_fill_plan` call, mask lifecycle, stale protection, safe DOM rendering, copy. All legacy logic removed. |
| `public/shared/js/fill-planner-core.js` (new) | DOM-free: request validation, exact decimal helpers, response validation/model, warnings, plan and workings text. No allocation logic. |
| `public/shared/css/sasv-fill-planner.css` | Rewritten, scoped to `body.sasv-fill-planner`, shared tokens only. Desktop table, ≤640px cards. |
| `scripts/fill-planner/*` (new) | `fixtures.mjs`, `core.test.mjs`, `harness.mjs`, `browser.test.mjs`, `serve.mjs` (owner preview). |
| `package.json` | `test:fill-planner` script. |
| `docs/fill-planner/evidence/*.png` | Screenshots from the mocked browser run. |

Removed: client bulk deduction, per-line `product_skus` lookups at calculate time, separate normal/debug RPCs, overshoot switch, benefit/score text, `v_fill_inputs` and `sku_stock_snapshot` reads, `v_sku_mrp_current` pricing reads, depot-wise pre-calculation metrics table, global snapshot chip, localStorage-free (nothing is persisted).

## Server contract compatibility
Single call `supabase.rpc("calc_fill_plan", { p_product_id, p_bulk_base_qty (string), p_urgent, p_excluded })`, all four args always sent. Policy `coverage-20261215`. The response is validated strictly (object, `rows` array, product match, whole-number units, decimal totals); legacy array output, `null` or `{}` is a failure, never an empty plan. 42501 → denied state; 22023 → server message shown as text, inputs retained; JWT/session → expired state; timeout (60 s, aborts the request), transport and other errors → message, no plan. Bulk totals and row base quantities are displayed and summed as exact decimal strings (BigInt), never floating-point sums.

Remaining direct reads: `products` (id, item, uom_base, Active) for the picker and `product_skus` (id, pack_size, uom, active) for the urgent/exclusion lists — both pre-existing, needed before a calculation exists. They are untouched by permissions work; no grants were requested. Permission check: `app_has_permission('module:fill-planner','view')` strictly `true`, falling back to `get_user_permissions` (both canonical, both verified present with `authenticated` EXECUTE). Unconfirmable access fails closed.

## Test results (this run)
| Suite | Result |
|---|---|
| `core.test.mjs` (pure logic) | 14/14 pass |
| `browser.test.mjs` (Playwright/Chromium, **mocked** Supabase stub) | 27/27 pass |
| ESLint on all changed files | clean |
| `pec-protected-path-guard.test.mjs` | 486/486 pass |

Command: `NODE_PATH=<node_modules> PLAYWRIGHT_BROWSERS_PATH=D:/claude-sessions/pw-browsers npm run test:fill-planner`.

Covered functionally: pinned Sahacharadi 240/480 kg plans (fixtures reproduce the released quantities exactly); exact request shape; no stock/forecast/pricing reads; urgent-only, mixed, exclusions, all-excluded; invalid/duplicate/conflicting urgent input; high-MOS warnings (existing / increased / newly crossed, missing forecast, missing snapshot, slow mover, residual); copy of plan and workings equals the screen; mask present *at the moment the RPC is invoked*, duplicate click/Enter ignored, mask removed on success and on each failure; stale response after product change discarded; rapid product switching; input change marks plan stale and disables copy; real searchable picker.

Security (mocked, plus static review): denied user sees no module and issues no product/calculation request; permission failure fails closed; server 42501 and expired session clear the plan; sign-out clears results and inputs and navigates Home; a different user signing in never sees the previous plan; all database strings (product names, SKU labels, warnings, item) rendered via `textContent` — `<img onerror>` / `<script>` probes stay inert; no `innerHTML` with data; no service key, no credential fallback, no URL/query parameters influence permissions; no persistent cache of results.

Responsive: screenshots in `docs/fill-planner/evidence/` (desktop 1280 plan, excluded+urgent, mask, workings, access denied; mobile 390 inputs and plan). 390px has no horizontal overflow (asserted).

## Hosted verification — what was and was not done
* **Done (read-only, live project `qhmoqtxpeasamtlxaoak`, executed as the database owner through SQL, NOT PostgREST and NOT a signed-in user):** both `calc_fill_plan` overloads present with `authenticated` EXECUTE; JSON overload returns the documented row keys; product 247 at 240 kg → 100 mL 0/1, 200 mL 0/0, 450 mL 214/94, 5 L 16/9, used 239.967, residual 0.033; 480 kg → 0/21, 0/0, 441/193, 33/15, used 479.934, residual 0.066; urgent-only 4.55 kg (5 L OK ×1) exact, `residual_reason none`; mixed with 200 mL excluded; all-excluded → residual 240, `all_excluded`. Inputs were unchanged from the pinned baseline.
* **Not done:** hosted PostgREST HTTPS calls with an authorised user session, role-denial matrix on the hosted API, and signed-in Electron/PWA acceptance. No signed-in session is available to this run; none is claimed. The owner's local sign-in covers this (below).

## Owner local acceptance
1. Electron: `npm start`, open Fill Planner from Home (shared route unchanged).
2. Browser: `node scripts/fill-planner/serve.mjs 5200` (already started during this session), sign in at `http://127.0.0.1:5200/utilities-hub/index.html`, then open `http://127.0.0.1:5200/shared/fill-planner.html`. Uses the real project; the calculation is read-only.
3. Check: Sahacharadi Thailam 240 and 480 against the pinned quantities; exclude 100 mL; add an urgent 5 L OK pack; urgent-only 4.55; copy plan / copy workings; phone-width layout; an account without `module:fill-planner` (denied) and an external reviewer (server denial).

## Known limitations / follow-ups
* **Service worker:** `fill-planner.js/css` were cache-first, so stale copies are a risk. I bumped asset query strings (`?v=20261215-fp1`, new cache keys; HTML is network-first) rather than editing `public/sw.js`, which is a protected path needing an owner-approved pin in `scripts/lib/pec-protected-path-guard.mjs`. Recommended at PR time: add the three Fill Planner assets to the network-first list and advance `CACHE_NAME` (v397) together with that pin — owner decision.
* No pre-calculation stock/MOS/price table: those needed direct reads of stock snapshots, forecasts and pricing outside the canonical result. Stock, MOS and snapshot date now appear in the plan after calculation. If the owner wants pre-calculation metrics or MRP shown, that requires a separately reviewed server projection.
* The pre-calculation SKU list comes from `product_skus` (active), which may include a non-commercial SKU the server rejects (22023, shown as text).
* JSON numbers are parsed by the Supabase SDK as doubles before the client sees them; values beyond ~15 significant digits cannot be preserved (not reachable with current data).
* The mocked suite cannot prove hosted RPC routing; see above. `ei-number-presentation`/KYC baseline failures noted in memory are unrelated and were not run.
* No server work is required.
