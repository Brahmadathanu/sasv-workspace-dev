# Receipt 48 — Consolidated closure package after Receipt 47 (2026-12-11)

Not done by this receipt: no C2 publication, planner cutover, PR #583 merge, Approval D, cron 77 reactivation, Tally extraction, or opening-evidence write. Production changes are limited to the two migrations in §A.

## A. Applied and independently verified
| Change | Migration (registry row present) | sha256 | Verification |
|---|---|---|---|
| Spray-drying voucher classification (task 1) | `20261211160000_inv_spray_processing_receipt_classification` | `726d4d02…c04a7` | Reviewed against live definitions first: anchors unique in classifier, `ingest_inv_movement_day`, `inv_reclassify_movements`; `inv_movement_resolve_line` (R45 guard text at position 2659) untouched and still present after apply. Result: 6 `processing_release` + 6 `processing_output`, signs 0/0/0, all CLASSIFIED; physical quantities identical (asserted before/after in the migration); processing mass reduction 1,262.170 Kg (W/0243 279.100, W/0337 276.400, W/0020 75.570, W/0270 276.400, W/0074 267.950, W/0215 86.750) now shown in `v_inv_spray_processing_reconciliation`, not as wastage. Ordinary wastage unchanged: 3,188 `wastage` (sign +1 each), 3,120 `wastage_recovery` (−1). Both hooked functions contain the processing call. The 10,000-tablet dispatch has no receipt invented. |
| Tracked receipt-invoice relationships (task 2) | `20261211170000_inv_tracked_receipt_invoice_exact_groups` | `a91fce59…a1b43` | Dry-run then apply: 21 `settled_receipt` groups, 24 invoice lines, 28 receipt lines (52 members), every group `EXACT_SETTLEMENT`; invoice qty = receipt qty, receipts on/before first invoice and ≤150 days, same item/unit/company, no other receipt or purchase line sharing the tracking number in the window. Post-state: 0 stale members, 0 groups in STALE/INCOMPLETE/CHRONOLOGY/QUANTITY review, no line in two groups. Receipt physical effect unchanged. |
Rollbacks, never executed: `prepared/R48_SPRAY_ROLLBACK.sql`, `prepared/R49_TRACKED_GROUPS_ROLLBACK.sql`. Both migrations pinned in `scripts/lib/pec-protected-path-guard.mjs` (13 pinned paths).

Red/White (Receipt 47, `20261211150000`) remains applied; item 1289 stays inactive (decision 3: no authoritative current procurement or active-BOM evidence was found or sought, so no activation). Historical movements are mapped to 1289 regardless.

## B. Tracked-pair evidence (task 2) — 62 lines classified
Key = item + unit + tracking number over the 63 unlinked tracked purchase lines that have a tracking number and a normalised quantity.
| Verdict | Invoice lines | Outcome |
|---|---:|---|
| Exact quantity, single ledger, unique allocation | 24 (21 groups) | **grouped** |
| Receipt dated in the earlier financial-year ledger (e.g. FY26-27 invoice 1701 vs receipts numbered 36 dated 2026-03-31 in SASV 2025-2026); 33 keys equal on quantity | 35 | exception — `inv_warehouse_receipt_invoice_member` is keyed on (group, company), so a cross-ledger group cannot be stored; needs a schema decision |
| Receipt short of invoice, or quantity/ambiguity | 3 | exception |
| No receipt found (303/31, item 264) | 1 | exception |
Remaining at INVOICE_RELATIONSHIP_REVIEW: 1,560 lines (was 1,584).

## C. The 335 held records (task 5)
Held records stay **335**: no record became fully clear, because each affected item still has other held lines. Held lines in comparator scope fell by 22 (FY24-25 1, FY25-26 19, FY26-27 2). Current invoice-relationship backlog by cause: A mapping (item unmapped) 479; B UOM no conversion 5; D tracked, receipt in other ledger 35; E tracked quantity/ambiguity 3; F tracked, no receipt 1; G untracked, earlier receipts exist (linkage evidence absent) 945; H untracked, receipts only later 65; I untracked, item has no receipt notes 27. Mapping and UOM problems (A, B) are 484 of 1,560; true linkage deficiencies are G, H, I (1,037) plus D–F (39). Record-level causes from Receipt 46 (200 invoice-only, 58 purchase-return only, 41 missing-original-issue only, 36 combined) are unchanged. No correction beyond §A is evidence-supported without new source evidence.

## D. Podimarunnu (task 4)
Eight Stock Item Register exports, with Tally company, exact item name, period, row and discrepancy, are in `PODIMARUNNU_REGISTER_EXPORT_REQUEST.md`. Nothing extracted.

## E. Comparator rerun (task 9) — denominator reconciled to Receipt 46
| | Receipt 46 | Now |
|---|---:|---:|
| Records | 4,226 | **4,228** |
| Parity | 3,878 | **3,882** |
| Hold | 335 | 335 |
| Mismatch | 12 | **10** |
| Negative book | 1 | 1 |
Population +2: item 1289 (Red/White) enters FY25-26 and FY26-27 at parity. Mismatch −2: item 2694 (Dark Maroon) FY24-25 and FY25-26 now exact (inward 300,000 / outward 184,000; 107,200 / 175,200). Remaining mismatches: the eight Podimarunnu records (§D) and Foil item 2843 FY24-25 and FY25-26 (29.3 Kg Material Out, unclassified, owner decision). Negative: item 68 FY26-27, −0.455. Red/White FY24-25 is not in the population: Tally's opening for that row is blank (`BLANK_OPENING`); canonical inward 147,800, outward 89,800, closing 58,000 equal Tally, so it would be parity if blank opening were treated as zero. That is an opening-evidence convention and was not applied.

## F. Verifications (task 10)
- Scoped consumption qualification at anchor 2026-11-01: **2,640 / 2,638 / 2,632 of 2,642** (3/6/12-month), unchanged. The live rate view still shows `UNRESOLVED_IDENTITIES` for all items because its own gate counts month-level unmapped lines; that is a mapping backlog, not accepted.
- Fire Wood (item 283): consumption equals replenishment each month (Jun 105,000; Jul 26,400; Aug 44,300; Sep 39,300; Oct 22,700; Nov 53,450 Kg), May 0.
- Duplicate stock effects: 0 duplicate (guid, line_key) and 0 duplicate (company, guid, line_key, line_hash) among 177,054 lines.
- Source signatures: Stock Summary workbook SHA-256 for 2024-2025, 2025-2026, 2026-2027 equal the stored `summary_sha256` values.
- Integrity exceptions remaining (not accepted): 8 UNCLASSIFIED lines — 6 `Material Out` (Wip Balasarvangam, Wip Ksheerabala 101 ×2, Wip Nirgundyadi Erandam ×2, Printed Al Foil Chathilinga Thailam 29.3 Kg) and 2 `Stock Journal : RMS` (130 A 400 G HDPE Jar PP Wad 918 Nos, Bulk Stock Murukkanvithai Mathirai 4,800 Nos); 479 unmapped invoice lines; 5 unit-conversion lines.

## G. CI and migrations (tasks 6–8)
- CRLF root cause: seven reviewed migrations are committed with CR bytes; the repo rule `*.sql text eol=lf` plus a Windows `core.autocrlf=true` checkout made Git treat them as modified, and `git add` re-normalised them (commit `547dbd99` did exactly that and **failed** `PEC Integrated Browser Acceptance`, run 48780481790, because their SHA-256 pins no longer matched). Fix: `.gitattributes` marks those seven `-text`; they now show clean locally; `scripts/migration-eol-guard.test.mjs` fails if any CR-bearing migration is not exempt or the set changes; the guard, resolver-guard, spray-hook and eol tests are added to the `sasv-inventory-readiness` workflow.
- Clean-install: design only, in `FRESH_INSTALL_MIGRATION_DESIGN.md`. Four applied migrations (R45, item 251, Red/White, tracked groups) would stop a fresh `db reset`; no registered bytes changed, nothing marked applied. Needs a reviewer's choice between a fresh-install overlay (recommended) and in-place amendment.
- Local results: protected-path guard 444/444 pass; resolver guard 2/2; spray hook 2/2; EOL guard 2/2.
- Definitive CI on PR #583 head `87074ee5`: `SASV inventory readiness` run 48783881535 **success**; `PEC Integrated Browser Acceptance` run 48783881976 **success** (this run includes the new guard tests). Earlier head `5029eed6` also passed both; `547dbd99` failed integrated-pec for the normalisation reason above. The documentation-only commit that records these results is not separately re-run here.

## H. Monitoring (task 11) — periods not shortened, policy not changed
Since 5 Dec: 1,343 receipts, 26 non-success (0 parser failures), all 26 recovered by a later success for the same company and date, 0 unrecovered. Last failure 11 Dec 04:13 UTC (09:43 IST, receipt 1332). Cron 77 inactive.
- **Strict** (zero non-success receipts per day): clean full days — 7 Dec only; failures on 6, 8, 9, 10, 11 Dec. The three-day focused period cannot complete before 14 Dec 09:43 IST and no seven-day count has started.
- **Proposed outcome-based** (every failure recovered, no parser or unrecovered failure): 6–10 Dec qualify; 11 Dec qualifies if it closes with nothing unrecovered. Not accepted by the owner, so reported separately and not used for any gate.

## I. Remaining local evidence
Eight Podimarunnu Stock Item Registers; owner view on Foil 29.3 Kg, perfume Kg/L holds, Red/White FY24-25 blank opening; source evidence for untracked invoice linkage (945 lines).

## J. Owner decisions that are genuinely indispensable
1. Approve the eight register exports (§D).
2. Choose the fresh-install approach (overlay recommended).
3. Schema decision for cross-ledger tracked groups (35 lines).
4. Formal acceptance (or not) of the outcome-based monitoring rule.
5. 10,000-tablet dispatch without receipt; Foil 29.3 Kg; eight opening-evidence writes remain unauthorised.
