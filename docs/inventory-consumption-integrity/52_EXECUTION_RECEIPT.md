# Receipt 52 — C2 preview operational-readiness package (2026-12-11)

**Not done (as instructed):** C2 is not the default stock reader; no planner cutover; PR #583 not merged; the eight opening-evidence writes not executed; Approval D not started; no historical extraction; cron 77 remains inactive. Formal progress stays **12/14**: milestone 13 (scheduled end-to-end acceptance window) and 14 (Approval D) are open.

## 1. Owner grant and identity
`drbrahmadathanu@gmail.com` matched exactly one `auth.users` row (id `dff17104-c02a-4bca-95b1-e8ddff46a9b6`, name "Brahmadathan U", `profiles.role` admin; already held `module:stock-purchase-explorer` and `module:procurement-execution-console`). `module:inventory-c2-preview` was granted to that single user id only (view yes, edit no; `meta.via = receipt_52_owner_grant`). Holders of the permission: that one user. Revoke: `delete from public.user_permissions_canonical where target='module:inventory-c2-preview'`.

## 2. Authenticated access, permissions, flag, kill switch (server, rolled-back transactions as the owner's JWT claims)
Owner served (Fire Wood 283: 65,280, MOS 1.3453; Anchanakkallu 68: −0.455, MOS unavailable). Reviewer without the preview permission denied; wrong module denied; 501 items rejected; anon and PUBLIC have no execute; kill switch returns `enabled:false` and no rows. Client flag `?inventoryStock=c2` stays default-off.
**Not verified:** the live authenticated page itself. This cloud session cannot sign in as the owner and its network policy blocks the deploy-preview host, so the owner's walk-through is the only first look at the real UI.

## 3. Timed-out confirmation (Receipt 51 follow-up)
The previous combined test timed out waiting on a Supabase confirmation. Read-only verification afterwards showed **no persisted change**: snapshot generation 1, status FRESH, `invalidated_*` null, certification row 283 unchanged (`certified_at` 14:47:04), 1,335 certifications, `serving_enabled` true, kill switch enabled, one permission holder, no active transactions, no locks. The confirmation was neither bypassed nor retried; all mutation tests moved to a disposable database (section 5).

## 4. Serving architecture (migration `20261211220000_inv_c2_serving_layer`, rollback `prepared/R54_C2_SERVING_LAYER_ROLLBACK.sql`, never executed)
- `app_private.inv_c2_serving`: indexed snapshot of `v_inv_c2_stock_mos_shadow` (PK stock_item_id, indexes on category/status and MOS status); full build 46 s, 2,619 rows.
- `app_private.inv_c2_serving_state`: status (EMPTY/FRESH/INVALIDATED), generation, fingerprint, max age 6 h, `serving_enabled` rollback switch, last error.
- Freshness: the RPC serves the snapshot only if status FRESH, age under 6 h, and the **source fingerprint** (certifications, COMPLETE extract batches, rate preview, active item set, IST date) equals the stored one; otherwise it reads the live path and reports `source` and `fallback_reason`.
- Certification invalidation: statement triggers on `inv_c2_certified_closing` (insert, update, delete) set INVALIDATED immediately.
- Refresh `app_private.inv_c2_serving_refresh(force)`: single-flight advisory lock, skips when provably current (and under 3 h old), refuses an empty source, swaps rows atomically, records errors and leaves the state INVALIDATED on failure. A statement-timeout cancel aborts the transaction and leaves the old fingerprint; the RPC still compares fingerprint and age, so stale data is never served as current.
- Schedule: **cron job 79 `inv_c2_serving_refresh`, `55 0,1,3-21,23 * * *`**, `statement_timeout 4min`. Chosen to avoid job 75 (:15), 74 (:20/:40), 71/72 (23:15/00:15), the 02:00–02:50 and 22:00–22:50 materialised-view/snapshot cluster, costing job 68 (every 5 min, light) and 66/67 (20:30). The refresh is a no-op when nothing changed; it reads only and writes only its own two tables. Cron 77 untouched.
- Residual limit: changes that do not move the fingerprint (a classification migration, a mapping edit) are bounded by the 6 h maximum age; run `select app_private.inv_c2_serving_refresh(true)` after such a change.

## 5. Tests
- **Production, read-only, all 2,619 materials:** full outer join of snapshot vs live view on 14 columns: **2,619 both sides, 0 only-live, 0 only-snapshot, 0 mismatched**; fingerprint current.
- **RPC performance (production, owner claims):** 500 items 125 ms, 5 items 105 ms, summary 101 ms, all `source=SERVING` (was about 3 s; fingerprint check about 100 ms of that).
- **Fixture database (disposable PostgreSQL 16 built from the repository migration bytes; `scripts/c2-serving-fixture/`, wrapper `scripts/c2-serving-fixture.test.mjs`, in CI):** 27 checks pass: snapshot parity, skip-when-current, owner permitted, reviewer denied, authenticated cannot read the snapshot table or call refresh, certification insert/update/delete each invalidate and the RPC shows the live value or WITHHELD, refresh recovers, new extract batch and rate change fall back, expiry, `serving_enabled=false`, kill switch, empty-source refresh refused with error recorded and RPC reading live, recovery after failure, single-flight (a concurrent caller gets `SKIPPED_LOCKED`).
- **Repository:** guard pins now 18; migration file sha256 `4c7082c1…aabe0` equals the pin; registry version `20261211220000` equals the repo file name (the tool first stamped `20261211155922`; corrected, registry now consistent); the registered statement equals the file with comments removed (md5 `f836d8b4…c31a352`; comments are the only difference).
- No production UPDATE test was run.

## 6. Certification coverage (live snapshot, unchanged from Receipt 51)
Active 2,619: certified quantity 1,330 (50.8%): VERIFIED_BOOK_STOCK 1,237, VERIFIED_ZERO 91, NEGATIVE_BOOK 2; withheld 1,289 (not certified 1,285, unresolved movement 4). MOS available 915 (RM 432, PM 475, IND 8); verified-zero demand 413. Operationally relevant (any BOM/consumption/procurement): 1,196 of 2,298 (52.0%); consumption window 917/1,229 (74.6%); procurement since 2026-06-01 277/586 (47.3%). The 1,285 need opening evidence or Tally identity (owner decision, not requested here).

## 7. Monitoring (outcome-based rule; neither window shortened)
Latest runs: job 71 10 Dec 23:15, 72 11 Dec 00:15, 74 11 Dec 02:40, 75 11 Dec 16:15 all succeeded; 0 failures of jobs 71/72/74/75 in 24 h; FY2026-27 extracts COMPLETE through 10 Dec with 0 non-complete since 4 Dec; queue idle; cron 77 inactive (last run 11 Dec 07:31, before deactivation). The seven-day general and three-day focused windows continue; no gate was closed by this receipt.

## 8. Integration and CI
Fast-forward of `docs/post-c1-closure-evidence` (PR #583) from b338aa50: no concurrent remote changes; no force push; protected migration bytes unchanged. CI on the integrated code head `b60e984`: package, isolated, verify, integrated-pec all success (the first integrated-pec attempt failed before any test ran: the runner's Playwright browser install got a 403 from packages.microsoft.com; the failed job was re-run once and passed). Netlify deploy preview success. The head after this documentation-only line is recorded in PR #583's checks.

## 9. Owner acceptance links (sign in as yourself; the C2 values appear only with the flag)
- Desktop and mobile, Stock tab: `https://deploy-preview-583--sasv-utilities-hub.netlify.app/shared/stock-purchase-explorer.html?inventoryStock=c2`
- Desktop and mobile, indent export: `https://deploy-preview-583--sasv-utilities-hub.netlify.app/shared/procurement-execution-console.html?inventoryStock=c2`
- Same pages without the parameter show the unchanged legacy view (use them to compare).
What to confirm: C2 column labelled "C2 preview (company-wide, certified)"; Fire Wood 65,280 / MOS 1.3; Anchanakkallu red negative; a withheld item (e.g. 100 ML x 70 Nos Carton) amber with MOS unavailable; mobile card line; CSV Remarks note on the indent export. The deploy preview rebuilds on each push to the PR branch; the link above reflects the latest pushed head.

## 10. Remaining owner actions (only these)
(a) Walk through the two links above on desktop and phone and say accepted or list defects. (b) Later, separately: decision on the 1,285 withheld items; approvals for default reader, planner cutover, merge and Approval D.
