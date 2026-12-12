# Receipt 50 — C2 publication readiness and controlled-activation package, FY2026-27 (2026-12-11)

**Not done:** no C2 publication, no reader switched, no planner cutover, no PR #583 merge, no opening-evidence write, no Approval D, no cron change, no extraction. Production change: one additive, service-role-only shadow contract (`20261211200000`) and its FY2026-27 certification rows. Rollback: `prepared/R52_C2_SHADOW_ROLLBACK.sql` (never executed).

## 1. Review of the existing shadow contracts (task 1)
`APPROVAL_C_SHADOW_CONTRACTS.sql` (`v_inv_consumption_mos_shadow`) was never created in production and fixed `physical_stock_status` at `PHYSICAL_STOCK_UNVERIFIED` with a NULL numerator; `c2-book-stock-shadow.mjs` certifies only a **historical** same-cutoff equation (opening + inward − outward = closing) and has no notion of movements after the cutoff, extraction freshness or live exceptions. Live operational stock (`v_stock_current_by_item`) is the latest Tally snapshot table, gated by `ei_read_material_stock()`. Historical comparator parity therefore stays **certification evidence only**; this package builds current stock on top of it.

## 2. Design: dynamic certification (tasks 2–4)
New `public.inv_c2_certified_closing` (point-in-time Tally closing + the canonical inward/outward fingerprint, unit, source hash and row) and `public.v_inv_c2_stock_mos_shadow` (security invoker; revoked from public/anon/authenticated; service_role only). Current stock = certified closing + canonical postings after the cutoff, per active RM/PM/IND item, and is **withheld (NULL, never 0)** unless every condition holds:
| Status | Rule |
|---|---|
| `WITHHELD_NOT_CERTIFIED` | no parity certification row (held records, items absent from the Tally summary, mismatches) |
| `WITHHELD_CERTIFICATION_STALE` | default unit changed, or canonical inward/outward up to the cutoff no longer equals the certified fingerprint, or a held line appeared in scope (late/backdated posting, re-mapping, re-classification) |
| `WITHHELD_EXTRACTION_GAP` | a missing COMPLETE extract date after the cutoff |
| `WITHHELD_STALE_EXTRACTION` | extraction more than one day behind yesterday (IST) |
| `WITHHELD_UNRESOLVED_MOVEMENT` | any withheld / unit-mismatched line, unmapped-name line, or unresolved invoice/return relationship line after the cutoff |
| `NEGATIVE_BOOK_STOCK` | computed stock < 0, quantity shown, MOS unavailable |
| `VERIFIED_ZERO_STOCK` / `VERIFIED_BOOK_STOCK` | computed = 0 / > 0 |
MOS is non-NULL only for verified (or verified-zero) stock with `window_status_6m = VALID`, authoritative and fresh rate, and a positive rate; otherwise `mos_status` is `UNAVAILABLE_STOCK_UNCERTIFIED`, `UNAVAILABLE_NEGATIVE_STOCK`, `UNAVAILABLE_RATE_UNQUALIFIED` or `NO_DEMAND_VERIFIED_ZERO`.
Certification scope is company-wide (stock_scope COMPANY), same as the Stock Summary source; it does not certify godown-level stock.

## 3. Applied evidence (task 7)
- Registry: 902 rows, latest `20261211200000` (sha256 `9a520bc8…8245c`, file equals the registered statement). Certification: **1,281 rows** = 1,280 FY26-27 PARITY records (workbook sha `5eaa996a…24899c`, opening 2026-04-01, cutoff 2026-12-08), each accepted only after the database re-proved opening + inward − outward = Tally closing, plus the matching-negative record (item 68, −0.455).
- Dry run first (self-aborting): 1,280 inserted, statuses as below.
- Live statuses over 2,619 active RM/PM/IND items: `WITHHELD_NOT_CERTIFIED` 1,339; `VERIFIED_BOOK_STOCK` 1,212; `VERIFIED_ZERO_STOCK` 62; `WITHHELD_UNRESOLVED_MOVEMENT` 4; `NEGATIVE_BOOK_STOCK` 2. **Published coverage if activated now: 1,276 of 2,619 items with a certified quantity (1,274 verified incl. 62 zero, plus 2 negative; 48.7%); 1,343 are withheld and labelled.** MOS: 887 AVAILABLE, 387 `NO_DEMAND_VERIFIED_ZERO`, 0 MOS values on any non-verified stock.
- Representative cases (stock to 10 Dec, 2026-12-10): **Fire Wood (IND 283)** 65,280 Kg, 6-month rate 48,525 Kg/month, MOS 1.3; RM Aadutheendappala (D) 83.59, MOS 10.2; PM Meninokki 7 G Monocarton 4,290, MOS 6.2; verified zero: Aattinpaal with Nallenna (RM 40), 4 x 5 Inch PP Pouch (PM 1262), 48 MM Adhesive Tape (IND 2659), each 0 with MOS 0 where demand exists; verified-zero demand with stock: Arakkappodi (IND 76) 34, "no demand"; unresolved: 450 ML PET Bottle Ribbed Amber (PM 1367, 1 line) and Chempan Njerinjil (D) (RM 198, 2 lines) → stock NULL, MOS unavailable; negative: Anchanakkallu (68) −0.455 (certified, matches Tally) and Karimkoovalam (D) (394) −2.975 (arising after the cutoff).
- **Self-aborting stress tests on production** (nothing persisted): deleting extract date 9 Dec → all 1,280 certified rows `WITHHELD_EXTRACTION_GAP`; deleting 9 and 10 Dec → `WITHHELD_STALE_EXTRACTION`, no MOS anywhere; changing Fire Wood's default unit → `WITHHELD_CERTIFICATION_STALE`, MOS unavailable.

## 4. Production state, qualification, rollback, CI (task 5)
- Production: registry 902 (900 + `…190000` + `…200000`), queue idle (0 queued/running), monitoring: 1,343 receipts since 5 Dec, 26 non-success all recovered, 0 unrecovered, 0 parser failures, no new failure since Receipt 48.
- Current scoped consumption qualification (re-measured now): **2,640 / 2,638 / 2,632 of 2,642** (3/6/12 months), unchanged.
- Rollback readiness: R52 (this package) plus R48–R51 and earlier; the shadow contract is additive and nothing reads it, so rollback is a drop.
- CI: see the final head recorded in the closing message (protected-path guard now pins 16 migrations; new tests `c2-stock-shadow-display.test.mjs`).

## 5. Cron 77 correction (task 6)
Cron 77 `inv_targeted_journal_recovery_20261210` was a finite historical Journal-recovery controller. It stays inactive and is no longer listed as an acceptance or reactivation item; `FORMAL_ACCEPTANCE_REQUIREMENTS.md`, `C2_PUBLICATION_PACKAGE.md` and the tracker are corrected. Routine monitoring uses the existing recurring ETL scheduler: cron 71 daily probe 04:45 IST, 72 daily refresh 05:45 IST, 74 retrospective 45-day, 75 hourly recovery (all active).

## 6. Client integration and PWA acceptance evidence, nothing switched (task 8)
- Current readers of `v_stock_current_by_item`: `public/shared/js/procurement-execution-console.js:6750` and `public/shared/js/stock-purchase-explorer.js:1261`. Both stay unchanged.
- Prepared, unwired: `public/shared/js/c2-stock-shadow-display.js` (`describeC2Stock`) with `scripts/c2-stock-shadow-display.test.mjs` (in CI): withheld ≠ 0, verified zero and negative are separate conditions, MOS only when the server says AVAILABLE, shadow-migration grants are service_role only.
- Owner walk-through checklist for PWA acceptance (to run after activation behind a flag): Fire Wood shows 65,280 Kg, MOS 1.3; a withheld item shows "Not certified"/"Unresolved movement", never 0; Anchanakkallu and Karimkoovalam show negative quantity with MOS unavailable; verified-zero items show 0 and MOS 0; a "no demand" item shows no MOS; coverage banner states 1,276 of 2,619 items.

## 7. Verified activation package — requires your explicit approval, nothing below has been run
1. Add an authenticated, access-gated read surface for the shadow view (same gate as `ei_read_material_stock()`), FY2026-27 only; keep `v_stock_current_by_item` untouched.
2. Wire the two readers behind a feature flag using `describeC2Stock`, side by side with the current snapshot for one monthly cycle.
3. Operating rule: certification is point-in-time (cutoff 8 Dec). It stays valid while nothing re-posts to certified items and extraction stays current; a new Stock Summary export is needed to extend certification beyond the 1,276 items or to move the cutoff (an ongoing monthly input, not a historical extraction).
4. Rollback: switch the flag off; drop view/table per R52.
**Limits you should weigh:** 1,343 of 2,619 items (51%) have no certification and will show as withheld; the evidence is company-wide, not per godown; the unresolved-relationship exceptions and the 335 held records stay withheld by design, as you approved.

Owner decision needed: approve this activation package (step 1–2, FY2026-27, behind a flag), or hold.
