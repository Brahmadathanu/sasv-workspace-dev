# Receipt 51 — C2 controlled preview activation package, FY2026-27 (2026-12-11)

**Not done (as instructed):** C2 is not the default stock reader; no planner cutover; PR #583 not merged; the eight opening-evidence writes not executed; Approval D not started; no historical extraction or investigation; cron 77 remains inactive.

**Production changes (additive):** (1) 54 further certification rows (chain parity, record `prepared/C2_FY2627_CHAIN_CERTIFICATION_RECORD.md`); (2) migration `20261211210000_inv_c2_preview_access.sql` (sha256 `d4b170b0…58486`, registered, pinned in the guard, rollback `prepared/R53_C2_PREVIEW_ACCESS_ROLLBACK.sql`, never executed): permission target `module:inventory-c2-preview`, kill-switch table `app_private.inv_c2_preview_control`, RPC `public.inv_c2_stock_mos_preview`. **No user holds the new permission yet**, so nothing is visible to anyone until the owner grants it.

## 1. Access control and feature flag
- RPC requires an authenticated user with BOTH the calling screen's module permission (`stock-purchase-explorer` or `procurement-execution-console`) AND `module:inventory-c2-preview`; anon and PUBLIC have no execute; max 500 items per call; company-wide scope reported in every response.
- Client flag: `?inventoryStock=c2` (default off). Without it the new module is inert. Rollback: drop the parameter (client) or `update app_private.inv_c2_preview_control set enabled=false` (server, RPC then returns `enabled:false` and clients fall back to legacy only).
- Readers wired: Stock Purchase Explorer stock tab (table column and mobile card line) and Procurement Execution Console indent export (CSV Remarks note). The existing `v_stock_current_by_item` quantities stay, C2 is shown beside them and labelled "C2 preview (company-wide, certified)". The godown-specific RM Receiving views are untouched; company-wide quantities are never substituted into them.

## 2. Population analysis of the 1,339 previously uncertified active materials
54 certified on existing authoritative evidence (Summary opening blank corroborated by an independent certified FY25-26 closing of exactly 0, in/out equal Tally, held 0). No missing data was treated as zero. Remaining **1,285** (RM / PM / IND):
| Category | Total | RM | PM | IND |
|---|---|---|---|---|
| Missing opening-stock evidence (blank opening not corroborated) | 519 | 404 | 61 | 54 |
| No Stock Summary identity or comparison coverage | 547 | 124 | 423 | 0 |
| Unresolved stock transactions | 160 | 91 | 68 | 1 |
| Active master item with no operational activity | 37 | 12 | 21 | 4 |
| Other genuine certification deficiency (in Summary, no parity) | 22 | 10 | 12 | 0 |
No further authoritatively verifiable zero-stock items exist beyond the 91 already certified.
Live statuses (2,619 active): VERIFIED_BOOK_STOCK 1,237; VERIFIED_ZERO_STOCK 91; NEGATIVE_BOOK_STOCK 2; WITHHELD_UNRESOLVED_MOVEMENT 4; WITHHELD_NOT_CERTIFIED 1,285. MOS AVAILABLE 915 (RM 432, PM 475, IND 8).

## 3. Certification coverage (certified quantity / active)
| Population | RM | PM | IND | Total |
|---|---|---|---|---|
| All active | 582/1,226 (47.5%) | 734/1,320 (55.6%) | 14/73 (19.2%) | 1,330/2,619 (50.8%) |
| On a BOM line | 447/930 | 659/1,219 | 1/1 | 1,107/2,150 |
| Consumption in 6-month valid window | 434/657 | 475/563 | 8/9 | 917/1,229 |
| Procurement since 2026-06-01 | 141/382 | 130/177 | 6/27 | 277/586 |
| Any of BOM / consumption / procurement | 511/1,030 | 677/1,239 | 8/29 | 1,196/2,298 |
(No BOM "active" flag exists; any BOM line counts.) Coverage is low for recently procured RM and IND: those are the materials the owner should expect to see withheld.

## 4. MOS calculation basis (verified)
MOS = certified-and-roll-forwarded company-wide stock ÷ 6-month **replenishment** average monthly consumption (`v_inv_consumption_rate_scoped`, window to 2026-11, six VALID months), exact numeric division, no rounding in storage, displayed to one decimal. Zero demand with a verified-zero window → `NO_DEMAND_VERIFIED_ZERO` (no MOS); negative stock → `UNAVAILABLE_NEGATIVE_STOCK`; withheld or uncertified → unavailable, never zero. Fire Wood (IND 283): 65,280 Kg ÷ 48,525 = 1.345 → 1.3. Others: Meninokki 7 G Monocarton 4,290 ÷ 696.67 = 6.16; Aattinpaal with Nallenna (verified zero) 0 ÷ 2.5 = 0.0; Anchanakkallu −0.455 negative, MOS unavailable; Chempan Njerinjil (D) 2 unresolved lines, withheld; 100 ML x 70 Nos Carton not certified, withheld. The RPC's MOS equals the shadow view's for a 30-item sample across all four MOS states: 0 mismatches.

## 5. Tests
- Server (self-aborting dry run, then applied): module permission alone denied; wrong module denied; no session denied; 501 items rejected; permitted caller receives Fire Wood 65,280 / MOS 1.3; kill switch returns `enabled:false`, no rows; anon no execute.
- Client (browser against a stub of the RPC returning real production values): flag off shows legacy only; flag on shows verified, verified-zero, negative (red), withheld (amber) and MOS-unavailable reasons; RPC refusal or kill switch shows "Unavailable" and legacy stock stays; mobile layout (375 px) uses the existing card list. The harness table is not responsive, so the mobile check covers the card line only.
- Export: CSV Remarks carry "C2 preview, company-wide: …" only under the flag; PDF and Tally quantity unchanged.
- Performance: the shadow view joined to the scoped rate view takes 33–43 s per item lookup (planner), so the RPC reads stock from the view and rates from the rate preview directly: **about 3 s for a page of 3–30 items, 2.6 s for 500**, 2.5 s for the summary. Acceptable for preview; the C2 publication gate should materialise the view.
- Repo tests: new `scripts/c2-preview-flag.test.mjs`, guard now pins 17 migrations; both in CI.

## 6. Routine monitoring and ETL freshness
Cron 71 (daily probe), 72 (daily refresh), 74 (45-day retrospective), 75 (hourly recovery) active and succeeded on their latest runs (72: 11 Dec 00:15 UTC; 75: 11 Dec 15:15 UTC). **Cron 77 inactive.** FY2026-27 extracts COMPLETE through 10 Dec (IST now 11 Dec 21:12), 8 of 8 recent days COMPLETE, 0 non-complete, rate data fresh.

## 7. Preview URL and exact remaining operational acceptance
Preview (after the branch deploys): `https://deploy-preview-583--sasv-utilities-hub.netlify.app/shared/stock-purchase-explorer.html?inventoryStock=c2` (Stock tab) and `…/shared/procurement-execution-console.html?inventoryStock=c2`. Reviewers see C2 only when the owner grants `module:inventory-c2-preview`. Screenshots exist for the stub harness only; I could not sign in as a reviewer, so the live authenticated page has not been looked at.
Remaining before any publication decision: (a) owner grants the preview permission to named reviewers; (b) reviewers check the Stock tab and PEC export on phone and desktop; (c) 7-day / 3-day outcome-based monitoring completes; (d) decision on the 1,285 withheld items (needs opening evidence or Tally identity; not requested here); (e) materialise the shadow view before default publication; (f) separate owner approvals for default reader, planner cutover, merge and Approval D.
