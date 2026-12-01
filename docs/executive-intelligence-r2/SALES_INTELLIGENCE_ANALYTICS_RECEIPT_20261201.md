# R8 Sales Intelligence analytics extension: implementation receipt (1 December 2026)

Extends draft PR #563 (baseline 84dd0b69, assignment 06870bca). Client only: no migration, data write, Tally request, ETL, cron, staff permission change, PEC/costing change, release or Sales Viewer retirement. No new RPC: only the deployed ei_sales_territory, ei_sales_exceptions, ei_sales_history, ei_management_alerts and existing Products contracts. Assets `executive-mis-dashboard.js?mis-c1=ei-r8-intel-1`, `executive-intelligence-model.js?ei-r8=8`.

## Implemented
- **Request path:** one cached (5 min), de-duplicated and sequenced path for every analytical request, shared by Sales, Overview and Alerts. Complete-set requests never run concurrently; a 57014 is reported with a retry that resends the identical request (no larger limit).
- **Summary Rankings:** product, category, subcategory, group, subgroup, selling region, selling godown; Top/Bottom 5/10/20/50; sales value (server-sorted, one bounded request), growth and change vs preceding or year ago, and contribution (ranked only over one complete ALL_FILTERED export, never a page); default MTD; concentration only from the server contribution over a valid largest-first set; current-vs-comparison bars (hatched when negative), table view, drill-through (product to Territory by region, hierarchy and selling geography to Products with a valid ancestor chain). Missing observations, undefined growth and the unresolved group are excluded and counted, never ranked as zero. Existing cards and matched-period controls unchanged.
- **Products:** collapsed "Product performance analysis" (own period, product or SKU, rank metric, N, comparison), current-vs-comparison bars, packages/ASP/purchasing customers table, pack-size caveat, growth-and-share quadrant with configurable thresholds (defaults 0% growth, 2% share; exclusions explained). Nothing is requested until opened. The MTD register is untouched.
- **History:** trend review (highest/lowest/latest closed month, gaps not zero) with an explicit seasonality limit (needs 24 comparable months), and a bounded comparison chart (at most 5 groups from the loaded rows, ordered by latest-month value, disclosed).
- **Territory:** current-vs-comparison bars for the first 10 loaded rows, comparison selector, per-row Drill in (geography row ranks products inside it; product or hierarchy row ranks regions for it).
- **Exceptions:** "Sales review indicators" panel: material decline, net returns, current-eligible SKUs with no recorded sales (never zero demand), attribution/classification gap. Configurable decline threshold (defaults 20% and INR 10,000, proposals not targets); thresholds re-derive with no request.
- **Overview:** compact "Sales insights" (leading product/group, largest year-ago increase, decline-review count) for Sales-authorised viewers only, loaded on request or from a warm cache.
- **Management Alerts:** separately labelled "Sales review indicators", shown only with both Alerts and Sales rights, separate request state (a Sales failure never blocks or hides the catalogue), same derivation and requests as Exceptions, evidence anchor/period, threshold, basis, review priority (fixed by check type, not business severity), deep link to the matching Sales view. No acknowledgement, push or persistence. Existing checks and the KYC link are unchanged.
- **Deep links:** `#sales/<view>?...` with whitelisted, validated parameters (activity, eligibility, review, group, lb, metric, period).
- Request cost of the review (Exceptions and Alerts): four requests (one complete product export, two SKU totals, one status), all cached. Pure rules are in the model file; no financial aggregation in the browser.

## Deferred / contract gaps (not worked around)
- **Cross-tab heatmap (product x territory):** ei_sales_territory groups by one dimension per request, so a complete cross-tab needs N requests (N+1 fan-out). Deferred; Territory drill-in covers the bounded alternative. A server cross-tab grouping would close it.
- **Persistent or alert-only reporting of Sales indicators:** not in ei_management_alerts; the indicators are computed on the page and labelled as such. A canonical server alert extension would be needed to persist them.
- **History comparison** is limited to rows loaded by ei_sales_history (page size 50); a complete multi-product monthly set needs the export option of that contract (up to 20,000 rows), not used here to avoid an extra bulk request.
- Decline/growth ranking above 20,000 groups returns LIMIT_EXCEEDED and is shown as unavailable (narrow the scope).

## Verification (targeted, local Chromium, synthetic fixtures)
- New `sales-intelligence-analytics.test.mjs` (24): ranking over the full scope, ties, signed returns, nulls, thresholds, concentration, quadrant, review states (finding, clear, partial, unavailable), insights, drill chains, deep-link whitelisting, trend limits, cache/sequence/no-N+1, timeout retry, permissions (Alerts-only gets no Sales indicators or requests; no Sales right gets no insight), 320/1440 no-overflow.
- Updated expectations that the extension changes by design: asset keys, extra Rankings/review requests in call-order assertions (sales-performance-territory, executive-intelligence-live, executive-intelligence). Targeted runs of sales-performance-territory/r8, executive-intelligence-live, r8-access, executive-intelligence, executive-mis-c1 and static all pass. Not run: full regression, WebKit, hosted CI (reserved for after owner visual acceptance).
- Screenshots (synthetic fixture): `evidence/sales-intelligence-r8/` at 1440 and 390.

## Exact client blobs for governed WP10 pins (not pinned here)
- `public/shared/executive-mis-dashboard.html`: `75829d7ea9fc4b4593c141488be894294ec804b7`
- `public/shared/js/executive-mis-dashboard.js`: `3e836a2f79294c48a7141fa165fe499f75d79f1d`
- `public/shared/js/executive-intelligence-model.js`: `f96a5fa220aa6dda9705894388522043234689e2`
Final blobs are re-stated after owner visual acceptance.

## Preview and live check (run on the development PC)
```
node scripts/mis-c1/serve-ei-preview.mjs fixture    # synthetic, ?caps=full | view-only (Alerts-only) | sales
node scripts/mis-c1/serve-ei-preview.mjs live       # real client; sign in with an existing account
SUPABASE_URL=... SUPABASE_ANON_KEY=... SASV_ACCESS_TOKEN=... node scripts/mis-g7-reporting/sales-live-probe.mjs   # read-only latency and compatibility, now including the complete product export
```
