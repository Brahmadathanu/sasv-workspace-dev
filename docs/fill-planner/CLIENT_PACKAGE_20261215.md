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
| `package.json` | unchanged from main (the `test:fill-planner` convenience script was withdrawn so the Debtor KYC "no package change" regression stays strict). |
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


---

# Refinement R2 — usability and integration (same branch, same day)

Owner direction after provisional acceptance: keep the shared SASV design language, simplify for non-technical operators, progressive disclosure, narrow service-worker correction, commercial SKU filter, outstanding regression cases.

## What changed in R2
* **Design language.** No new visual system: the module still uses only shared tokens (`design-tokens.css`/`style.css`), the shared `.btn` set, the existing searchable product picker, the module's established `<details>` drawer pattern and the standard module header/HOME chrome. No shared component was altered.
* **Principal workflow on one screen:** Product → Available bulk → (optional) Filling preferences → Calculate → Fill plan. One panel for product/bulk, one collapsed drawer, one action row, one result panel.
* **Primary result = compact SKU-wise table:** `Pack | IK | OK | Total packs | Bulk`, an "All pack sizes" total row, and **Urgent / automatic columns only when urgent orders exist**. Bulk strip shows only *Available / Utilised / Residual* (urgent + automatic split appears under *Utilised* only when relevant). Phones (≤640 px) keep Pack, IK, OK, Total (and Urgent) and fit without scrolling; bulk and automatic split remain in Copy plan.
* **Progressive disclosure (three closed drawers, none nested):** *Filling preferences* (exclusions and urgent orders), *Stock and cover by region* (stock, demand, urgent, auto, MOS now/after, status, background notes), *Calculation workings* (human-readable, Copy workings).
* **Always visible, never only inside a drawer:** a one-line summary of active exclusions and urgent orders (shown even when the preferences drawer is closed); the residual-bulk warning; existing/increased/newly-excessive cover, missing forecast, missing stock snapshot and integrity warnings (first three items each, with "and N more" pointing to the detail drawer); a ⚠ review marker on a pack-size row whose projected cover exceeds 12 months. Background-only notes (slow-mover cap, generic server notes) are in the detail drawer. The 12-month flag remains a review flag, never a limit.
* **Copy plan** now mirrors the screen (compact SKU-wise table, same totals), so screen and clipboard still agree; Copy workings unchanged.
* **Commercial SKU filter.** The pack-size query now adds `is_sample = false` to the existing `is_active = true` filter — the exact criteria of the server (`is_active AND NOT is_sample`, migration `20261215155701`). It uses the same pre-existing `product_skus` read; no permission change. Server validation (22023) remains the authoritative safeguard.
* **Service worker (owner-approved narrow scope).** See below.

## Service worker and protected-path pin
Latest `origin/main` (`00e36815`) has `CACHE_NAME = "hub-cache-v396"` and no other branch uses v397, so this branch advances to **v397**. Changes to `public/sw.js` are exactly: the cache-name advance (comment text unchanged, as in the v6.5.1 precedent) and one network-first rule for `/shared/js/fill-planner.js`, `/shared/js/fill-planner-core.js` and `/shared/css/sasv-fill-planner.css`, added to the existing network-first group. No other caching behaviour changed. A new owner-reviewed pin `REVIEWED_FILL_PLANNER_SW_PINS` (exact path + exact head branch `claude/fill-planner-client-modernisation` + SHA-256 of the LF-normalised file) was added to `scripts/lib/pec-protected-path-guard.mjs` with positive and negative tests. Pinned release/guard tests that assert the current cache generation were advanced from v396 to v397 (assertion text only). The asset query strings `?v=20261215-fp2` remain as belt and braces.
**Because the pin hashes the exact file, any later edit to `public/sw.js` on this branch requires regenerating the pin.**

**Collateral test edits (assertion text only, no behaviour change):** about 40 existing tests that pin the current cache generation were advanced from `hub-cache-v396` to `hub-cache-v397`; `pec-protected-path-guard.test.mjs` gained a Fill Planner pin block (accept on its branch, reject on any other branch, extra character, removed rule, other cache generation, missing context, unreadable file, migration beside sw.js) and its two unconditional v396 assertions became conditional on the live file being that release; `wp10-g2-safeguards/wp11-approved-delta.mjs` gained the fourth exact permit (cache line + the four added lines); `mis-g7-reporting/static.test.mjs` accepts the sw.js only when it is the pinned hash. The `fixtures/sw-v39x.js` fixtures were left frozen. Before/after runs of all 139 service-worker-related scripts show no new failures; the ~85 scripts that already fail on main (missing local data, DB access, network) fail identically.

## Tests (R2)
* `node --test scripts/fill-planner/*.test.mjs`: core 14 + browser 35 + Electron 1 = **50 pass, 0 fail** (browser tests use a stubbed Supabase module; Electron test launches the real unpackaged app and runs the shared route through its loopback server).
* New regression cases: sample/inactive SKUs never offered; very small bulk (`0.0001`), very large bulk (exact decimal string; over-limit rejected before any call); zero-demand and unallocated results; delayed response (mask held, plan rendered); 60 s timeout (abort, message, mask cleared, retry succeeds); closed-drawer summary keeps exclusions/urgent visible; no nested drawers; phones 360/390 px with no page or table overflow and usable control heights.
* `scripts/pec-protected-path-guard.test.mjs`: 495/495.

## Local owner acceptance (R2)
1. `node scripts/fill-planner/serve.mjs 5200` (mock-free static preview of `public/`), open `http://localhost:5200/shared/fill-planner.html`; or run the Electron app from this worktree (`npm start`) and open Fill Planner from the Production hub.
2. Sign in with a user holding `module:fill-planner`; choose Sahacharadi Thailam, bulk 240 → Calculate; expect 450 mL 214/94 (308), 5 L 16/9 (25), utilised 239.967 kg, residual 0.033 kg.
3. Open *Filling preferences*, exclude a pack size, add an urgent order, collapse the drawer: the one-line summary remains. Recalculate; the plan shows Urgent/automatic columns.
4. Confirm only 100 mL, 200 mL, 450 mL, 5 L pack sizes are offered (no sample / inactive SKUs).

## Known limitations (unchanged by R2)
No pre-calculation metrics table (owner-accepted); the hosted-origin sign-in and a live Electron release are not exercised here; no server change was made or is needed.

## R2b — owner feedback on first local review
* **Decision inputs restored and visible.** The region detail is no longer closed after a calculation. It is open under the plan as *Stock, forecast, MOS and MRP by region* (collapsible): reference MRP, stock, forecast per month, 12-month average, demand used, MOS now, urgent, automatic, MOS after, status. All values come from the server plan, except reference MRP, which is one read-only lookup of `v_sku_mrp_current` for the product's eligible packs (the same view the previous planner used; a failed lookup only shows "—"). KKD is not shown separately: the canonical server plan works in IK and OK only.
* **Typography and layout aligned with Executive Intelligence:** 1 rem page title with an xs subtitle, cards with a soft header strip and shared shadow, a hairline indicator strip for Available / Utilised / Residual, 13 px tables with 3×8 px cells, xs muted column headers (no capitals), tabular numerals. Only shared tokens are used.
* Warnings are no longer duplicated between the page and the detail: decision-affecting notes sit with the plan, background server notes sit with the detail.
* Tests: 50 pass (detail open by default, new columns, MRP value, collapsible).

---

# R3 — legacy-first correction (16 December 2026) — supersedes R2 / R2b presentation where they differ

Owner direction (WORKFLOW_PLAN §12): the principal operator is an ordinary packaging assistant; the original screen is the baseline; modernise it incrementally, do not rebuild, do not remove useful information. Original files were retrieved from `00e36815` and rendered side by side with the local page.

## Flow now (same order as the original)
Header (title, **stock freshness chip**, HOME) → Product + Bulk → **SKU Metrics** (open as soon as a product is chosen) → **Urgent Orders (optional)** drawer → active-choices line → Calculate / Reset → Fill plan → Calculation workings.

## Legacy feature mapping
| Original element | Status | Now |
|---|---|---|
| Header snapshot chip (Today / Yesterday / Nd ago, dot colour) | **Restored** | Same chip and grammar, driven by the newest `v_sku_stock_current.as_of_date` for the pack sizes shown |
| Product picker (searchable), Bulk input + UOM | Retained | Unchanged; bulk is validated and sent as an exact decimal string |
| SKU Metrics table: MRP IK/OK | **Restored** | `v_sku_mrp_current` |
| SKU Metrics: Stock IK / KKD / OK | **Restored** | `v_sku_stock_current` by godown (HO_IK, KKD, HO_OK) — the same stock the server engine uses |
| SKU Metrics: Forecast IK / KKD / OK | **Restored, now governed** | `v_forecast_baseline_effective.demand_effective` for the planned month (server rule: next month after the 25th), by godown. The old page read raw `v_fill_inputs.forecast_units_pm`; that view is no longer used |
| SKU Metrics: MOS IK / KKD / OK | **Restored** | stock ÷ governed forecast, shown "—" without forecast |
| Mobile cards for SKU Metrics (IK/KKD/OK lines + MRP) | **Restored** | Same rows become one card per pack size ≤ 640 px |
| Urgent Orders drawer (SKU, Qty) | **Retained, extended** | Same drawer, SKU rows, now with IK and OK columns (regional commitments); no free-form lines, no duplicates possible |
| Fill result (region × SKU) + Target/Achieved MOS | **Relocated** | Result is SKU rows × IK / OK / Total (+ urgent / automatic only when urgent orders exist, + bulk). Target cover and MOS now / after per SKU-region are in *Stock and cover after filling* (closed technical drawer) |
| Result cards on mobile | Retained in spirit | Plan table keeps Pack, IK, OK, Total on phones |
| Calculation Workings drawer + Copy | **Retained** | Human-readable, server-derived; Copy workings; Copy plan mirrors the screen |
| Fill-plan copy summary | Retained | Compact table, same numbers as on screen |
| Allow overshoot | **Obsolete** | Removed by the owner decision (single canonical engine) |
| Client-side urgent deduction, second debug RPC, benefit scores, "Server Debug" workings, Auto-scroll | **Obsolete** | Replaced by one server call that returns urgent/automatic splits and workings data |
| Exclusion of a pack size | New (accepted) | An **Include** box on each SKU Metrics row; excluded rows are struck through, listed in the active-choices line, and cannot take urgent orders |

Removed from R2/R2b: the KPI-style indicator boxes (bulk reconciliation is now one plain line), the boxed "Filling preferences" drawer, per-panel header strips, and MRP/forecast columns inside the result detail (they live in SKU Metrics).

## What stays visible without opening anything
SKU Metrics (stock, forecast, MOS, MRP per pack and depot), the Include choices, the active-choices line (exclusions, urgent orders), bulk available / utilised / residual, decision-affecting warnings, and the plan table.

## Data access and limits
* No Supabase permission or migration change. The four read-only sources above already grant SELECT to `authenticated` (the server engine itself runs `SECURITY DEFINER`; these direct reads are the same existing grants the original page used).
* KKD is a depot of the IK region. Governed forecast exists per godown, so KKD stock, forecast and MOS are shown as in the original; the plan itself fills the IK **region** (IK depot + KKD) — stated under the table.
* SKU Metrics MOS uses the governed forecast; the plan's "MOS now" (detail drawer) uses the server's protected demand. They can differ slightly; both are labelled.
* Live finding, 16 Dec 2026: 450 mL and 5 L have no stock rows at all in `v_sku_stock_current`; the server treats this as zero stock and says so.
* No server dependency was identified for ChatGPT review: every pre-calculation field is available from existing authorised views.

## Verification
* `node --test scripts/fill-planner/*.test.mjs`: core 17, browser 37, Electron 1 — all mocked Supabase except where stated; the browser tests include SKU Metrics values per depot, forecast-month selection, read failure that does not block the plan, include/urgent interplay, drawers, phone (360/390) and tablet (768/820/1024) overflow.
* **Live (not mocked), read-only, signed-in session in the in-app browser against the production Supabase project:** product list loaded; SKU Metrics for Sahacharadi Thailam showed today's stock, MRP and governed forecast; Calculate at 240 kg returned 450 mL 214 IK / 94 OK, 5 L 16 IK / 9 OK, utilised 239.967 kg, residual 0.033 kg (matches the pinned baseline). Nothing is written by this module.
* Service worker: `sw.js` is unchanged by R3 (v397 + network-first rule + pin from R2).

---

# R4 — owner refinements, 13 points (16 December 2026)

| # | Request | Done |
|---|---|---|
| 1 | Modernise the SKU Metrics table | Rounded frame, tinted two-row head with group rules, airy rows, row hover; cover (MOS) below 1 month in red, above 12 in amber; MRP muted; Include checkbox column |
| 2 | Region/forecast note into a closed drawer | New closed drawer **About these figures** under SKU Metrics. A stock/forecast load failure still shows as a visible line inside SKU Metrics |
| 3 | Urgent Orders table modern and not left-bound | Full width, equal IK and OK columns, inputs fill their cells |
| 4 | Chevron instead of arrow head | CSS chevron on every drawer head (rotates when open) |
| 5 | Card heads like the Executive Intelligence board | Drawers are cards: border, radius, soft shadow, tinted title bar (same tokens as the EI overview groups) |
| 6 | Close SKU Metrics on Calculate | Closes when a valid Calculate starts (button or Enter); stays open if validation fails; reopens on Reset or a new product |
| 7 | Copy confirmation as a toast | Bottom-right toast ("Fill plan copied." / "Calculation workings copied."), full width at the bottom on phones, self-dismissing; the text beside the buttons is gone |
| 8 | Separator before the plan title | Hairline separator and spacing above "Fill plan — product" |
| 9 | Bulk figures as chips | Available / (Urgent / Automatic when urgent orders exist) / Utilised / Residual as pills; wrap two per row on phones. The residual reason is the Residual chip's tooltip and in the workings |
| 10 | Remove "Unallocated residual bulk" and "Missing stock snapshot" boxes | Removed from the page (still in the copied plan text and the workings). Review notes about excess cover stay |
| 11 | Modern plan table; "Total" row; no column totals | Tinted head, pack rows with total-packs emphasis, zero values muted, bulk column with a share-of-bulk bar. Footer row is **Total** and totals the bulk only; IK, OK, Total packs (and urgent/automatic) are blank. Same in the copied text |
| 12 | Detail drawer: remove server-notes box, modernise table | Notes box removed; region and status are pills; the header line shows the target cover |
| 13 | Workings as step-wise arithmetic | Replaced the prose with `name = expression = value` lines (ASCII operators), one block per pack size and region (pack, stock, baseline, protected baseline, adjustment, demand, MOS now, urgent, auto, total, bulk, MOS after, cap, status) plus Inputs, Rules and Bulk balance. The copy is the same lines under `[Block]` headings, so it reads as a worked calculation and splits cleanly for a script |

## Notes
* Arithmetic lines show the expression only when the server's own figures reproduce it (demand = max(0, protected baseline + adjustment); MOS after = (stock + auto) / demand). Otherwise only the server value is shown; nothing is recomputed into a different answer.
* `unit_limit = 1000000` is the server's value as received.
* No server, permission or `sw.js` change.

## Verification
* Fill Planner suite: 65 tests pass (core 19, browser 45, Electron 1), including toast position, chevron, chips on a 360 px phone, SKU Metrics close/reopen, Total row, step-wise workings, tablet and phone overflow.
* Live, read-only, signed-in in-app browser: Sahacharadi Thailam 240 kg — Enter calculates, SKU Metrics closes, chips read Available 240 / Utilised 239.967 / Residual 0.033, no residual or missing-snapshot boxes, Total row shows only 239.967.

---

# R5 — width and narrow-screen cards (16 December 2026)

| # | Request | Done |
|---|---|---|
| 1 | Content hugged the left on wide screens | The 1280 px cap on the page column is removed; product, SKU Metrics, urgent orders, plan and drawers now span the full viewport width (checked at 1920 px) |
| 2 | Compact, EI-styled SKU Metrics on narrow screens | At ≤ 640 px each pack size is one short card (about 110 px): tinted title bar with pack, MRP IK / OK and the Include box, then a three-line depot grid (Stock, Forecast, MOS under IK / KKD / OK). Same card grammar as the Executive Intelligence cards; excluded cards are muted and struck through |
| 3 | Card-styled fill plan on narrow screens | At ≤ 640 px the plan is a list of cards (as in the original Fill Planner): title bar with pack and total packs, then IK, OK (and Urgent, Automatic when present) and Bulk; a final Total card shows the bulk only |
| 4 | Remove the bar in the Bulk column | Removed; the column shows plain numbers |

Wide screens keep the tables; the card lists are a second presentation of the same data and the Include checkboxes in either drive the same exclusions. Tests: 68 pass (core 19, browser 48, Electron 1), including width at 1920, phone cards, card checkbox and no bar.

---

# R6 — alignment, cards, icons, text size, compact phone layout (16 December 2026)

| # | Request | Done |
|---|---|---|
| 1 | SKU Metrics header/data alignment | Only the corner SKU header is left aligned; the IK / KKD / OK and MRP headers are right aligned over their right-aligned numbers (the IK header under MRP had been left aligned by mistake) |
| 2 | About these figures inside SKU Metrics | Now a light disclosure under the table inside the SKU Metrics card (closed by default); the separate drawer is gone |
| 3 | SKU Metrics cards on a phone | Row separators, ₹ before the MRP figures in the title bar, a gap between the title bar and the first card, light tinted fill |
| 4, 10 | Urgent Orders cards | On a phone each pack size is a tinted card with a title bar and IK / OK inputs side by side (same inputs, no duplicate controls) |
| 5 | Oversized fonts | A text-size control (A− / A+) in the header: Small 87.5 %, Medium 100 %, Large 112.5 % of the root size; remembered on the device; Small by default on a phone, Medium on wide screens |
| 6 | Button icons | Calculate, Reset, Copy plan, Copy workings, Include all, text size, Try again and Back to Home carry an inline SVG; on a phone the labels become icon-only (accessible name and tooltip kept) |
| 7 | Fill plan cards fill | Same light tint as the other cards |
| 8 | Stock and cover after filling as cards on a phone | One card per pack size and region: title bar with region and status, then Stock, Forecast / mo, 12-mo avg, Demand used, MOS now, Urgent, Auto, MOS after |
| 9 | Less vertical scrolling on a phone | Subtitle hidden, tighter header and drawer bars, tighter card padding, bulk chips on one row, a stray 18 px gap under the bulk field removed, smaller default text |

Tests: 75 pass (core 19, browser 55, Electron 1). The tinted fills use the shared action-primary-soft token mixed with the surface colour; no new colours.

---

# R7 — fixed text size, Fill Plan heading, simple copy (16 December 2026)

* **Text size is fixed and matches Executive Intelligence and Stock & Purchase Explorer.** The A− / A+ control is removed and no root scaling is applied (16 px root, the shared `--sasv-text-*` tokens: 13 px body and cells, 14 px titles, 18 px page title). An interim 15 px / 14 px scale was too small and was withdrawn.
* **Heading.** "Fill Plan" (no product name). The status pill and Copy button share the same line, on a phone too (the pill truncates before Copy would leave the screen).
* **Copy plan** is now the short floor format:

```
Date: 12/16/2026, 2:05:30 PM
Product: Sahacharadi Thailam
Bulk: 240 Kg

FILL PLAN FOR REMAINING BULK
Region IK:
450 mL x 214 Nos
5000 mL x 16 Nos

Region OK:
100 mL x 1 Nos
450 mL x 94 Nos
5000 mL x 9 Nos
```
  Zero lines are left out; an empty region reads "None". When urgent orders exist, a separate `URGENT ORDERS` block with the same layout comes first and the plan block lists only the automatic packs ("remaining bulk"). The date is the calculation time. Totals, residual and MOS are not in the copy (they are on screen and in the workings).

Tests: 77 pass.

---

# Release readiness (16 December 2026)

**Owner acceptance:** the owner approved the local implementation after R7 and the text-scale correction, and authorised client release preparation, including one scoped governance change (item 1 below).

## 1. Governance change (owner-authorised, scoped)

`scripts/wp10-g2-safeguards/fill-planner-approved-delta.mjs` pins the four client files by exact committed Git blob on branch `claude/fill-planner-client-modernisation` (same convention as `sw-registration-approved-delta.mjs`; no dirty or untracked exemption). `source.test.mjs` S4 consults it and a new test proves it rejects drift, other branches and other paths. No safeguard was disabled or relaxed and no other pin changed. Any further edit to one of the four files requires a deliberate re-pin.

Pinned files: `public/shared/fill-planner.html`, `public/shared/js/fill-planner.js`, `public/shared/js/fill-planner-core.js`, `public/shared/css/sasv-fill-planner.css`. `public/sw.js` carries the already-reviewed Fill Planner network-first rule (S5 passes).

## 2. Verification on the merged branch (main `1a28ad83` merged in)

* Fill Planner suite: 77 of 77 pass (core 20, browser 56, Electron 1); evidence screenshots in `evidence/` regenerated from the final design.
* ESLint on the Fill Planner files and the new pin module: clean. (`source.test.mjs:55`, a pre-existing `\[` escape in S3, is the only lint finding in the touched files and is not ours.)
* Repository safeguards, run as CI runs them in a clean LF checkout: `client-units`, `sw-delivery`, `source`, `draft-sql-static`, `phase1-registration`, `phase1-inventory` and `pec-protected-path-guard` all pass.

## 3. The 10 guard failures seen on a Windows working copy (also present on clean `origin/main`)

| Failures | Cause | Affects Fill Planner release? |
|---|---|---|
| `guards`, `horizon`, `preview`, `provenance` (4 files) | These suites need a local PostgreSQL and report SKIPPED, which the runner counts as failed; CI provisions PostgreSQL | No: environment only |
| `draft-sql-static` (S19, S20, S24) and `phase1-registration` (4 tests) | Windows `core.autocrlf` turns generated SQL and the guard registry into CRLF, so byte-parity and the `
` marker check fail; all pass in an LF checkout | No: Windows working-copy artefact |
| `wp09-g2-launcher-presentation/source.test.mjs` | Compares the tree with a historical WP09 authority commit, so any later main commit fails it (9 failing checks, identical on `origin/main`); no workflow or package script runs it | No: stale, not CI-gated; flagged for the programme owner, not changed here |

None was suppressed or edited.

## 4. Retained requirements (test evidence)

| Requirement | Evidence |
|---|---|
| Familiar legacy layout and SKU matrix | "SKU Metrics matrix…", header alignment, wide fill and phone card tests |
| Expandable supplementary information | "progressive disclosure…", About-inside-SKU-Metrics, workings and detail drawers |
| SASV design language | EI-matched text scale, card grammar and tokens (text-scale test) |
| Single canonical allocation, no client maths | "one canonical RPC with four named args…, no legacy reads" |
| Regional urgent orders and exclusions | "urgent orders and exclusions…", validation and conflict tests |
| Consolidated plan and exact reconciliation | 240 kg and 480 kg pinned plans; big and small bulk exactness |
| Permission and session security | denied, fail-closed, expiry, sign-out, user-switch and stale-response tests |
| Mask and workings | mask-before-RPC test; workings arithmetic and copy tests |
| PWA cache invalidation | `sw.js` cache generation v397 plus Fill Planner network-first rule; asset versions `20261216-fp8`; `sw-delivery` passes |

## 5. Second scoped governance authorisation (16 December 2026)

CI check `reporting` (Debtor KYC regression, `scripts/mis-g7-reporting/debtor-kyc-overview.test.mjs`) asserted that `public/sw.js` has no difference from main, which contradicts the owner-reviewed Fill Planner service-worker delta (cache v397 plus the network-first rule). ChatGPT independently reviewed the delta and confirmed it matches the approved Fill Planner delta; the owner then authorised a narrow correction:

* The test no longer lists `public/sw.js` in its raw no-diff check. It now reuses the existing canonical `normaliseApprovedSwDelta` (no new approval mechanism) and requires the normalised file to be **byte-identical to main**.
* The restrictions on `supabase`, `electron`, `package.json` and `package-lock.json` and every Debtor KYC functional and cache-version assertion are unchanged.
* A new test proves that an appended line, a widened network-first pattern, a different cache generation and an edited approved comment all still fail the comparison.
* While doing this the test caught an unintended change on this branch: `package.json` had a `test:fill-planner` convenience script and CRLF line endings. It is restored to main's version (the script was used by no workflow), so the "no package change" restriction stays strict. Use `node --test scripts/fill-planner/*.test.mjs`.

## 6. Third scoped governance authorisation: release scope for the Executive Intelligence scope guards (16 December 2026)

CI check `reporting` also runs `executive-intelligence-live.test.mjs` ("protected files…") and `executive-intelligence-r5.test.mjs` ("shared components…byte-identical"), which fail on any later change outside the Executive Intelligence module. ChatGPT reviewed the PR diff (including 42 mechanical cache-version test pins) and the owner authorised a bounded exception, implemented in `scripts/mis-g7-reporting/fill-planner-release-scope.mjs` and imported by those two tests:

* Active **only** on `claude/fill-planner-client-modernisation`; every other branch is unchanged.
* The four client files reuse the existing exact-blob pins; `public/sw.js` reuses the existing SHA-256 pin in the PEC protected-path guard. No approval mechanism is duplicated.
* Fill Planner docs, evidence images, module tests and the guard-registration files are each listed by exact path and exact committed blob. There is no directory-wide exemption.
* The 42 existing test files that only advance the service-worker cache generation are each listed by exact path and must equal main byte for byte after replacing `hub-cache-v396` with `hub-cache-v397`; any other difference fails.
* Uncommitted modification, deletion, a different blob or any unlisted path is still reported by the calling guard.
* `scripts/mis-g7-reporting/fill-planner-release-scope.test.mjs` proves the positive and negative cases with synthetic inputs, independent of the live cache generation, so it stays valid after later service-worker releases.
* Reproduced locally in an LF checkout with the same base as CI (the two guards silently skip on Windows paths).

---

# Merge and production record (16 December 2026)

| Item | Value |
|---|---|
| Pull request | #624, squash-merged to `main` |
| Merge commit | `be227962d44338d120afaee1ed4a74ddbb59a3f7` (branch head before squash `af25ea2a`) |
| CI at merge | 21 checks passed, 1 skipped by design (Netlify "Pages changed"); PR mergeable and clean against the latest main (no newer main commits) |
| Production deployment | Netlify production serves `public/sw.js` cache generation `hub-cache-v397` including the Fill Planner network-first rule, and `fill-planner.html` referencing assets `20261216-fp8` (HTTP 200) |
| Service-worker invalidation | The cache generation advance retires older cached copies; the module's script, logic and stylesheet are network-first, so an installed PWA cannot pair the new page with stale assets |
| Production acceptance | Owner final browser acceptance approved on 16 December 2026 |
| Electron | No separate release; Fill Planner is included in the next coordinated Electron release |
| Local development PC | `main` checkout fast-forwarded to the merge commit so `npm start` reflects the merged implementation; no unrelated local work was touched |
