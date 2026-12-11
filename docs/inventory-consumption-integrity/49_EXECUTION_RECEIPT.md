# Receipt 49 — Final technical closure (2026-12-11)

Not done: no C2 publication, planner cutover, PR #583 merge, Approval D, cron 77 reactivation, Tally extraction, opening-evidence write. Production changes: two migrations (§1). Rollbacks (never executed): `prepared/R50_STUB_RECOVERY_ROLLBACK.sql`, `prepared/R51_CROSS_FY_GROUPS_ROLLBACK.sql`.

## 1. Corrections applied and verified
| Migration (registry row present) | sha256 | Result |
|---|---|---|
| `20261211180000_inv_evidence_stale_stub_recovery` | `2364b5f2…05332` | 118 production-stub lines recovered (117 RM, 1 PM; 2,853.698 Kg) from aggregate evidence, each tied to its source key in `inv_movement_evidence_recovery`; evidence rows removed; new view `v_inv_stale_evidence_for_mapped_items` = 0 rows; policy `PRODUCTION_RECEIPT_SEMI_PM`; demand signs on recovered lines all 0 |
| `20261211190000_inv_cross_fy_receipt_invoice_groups` | `1a718237…86bc` | 33 cross-FY `settled_receipt` groups (34 invoice lines, 34 receipts), all `EXACT_SETTLEMENT`; 0 duplicate members |

**Podimarunnu root cause.** Semifinished "RM/PM - Issue" production-receipt vouchers (class `production_stub`) were written by ingest as aggregate evidence rows (no voucher identity) whenever the item was then unmapped or non-RM/PM/IND. When the item later became a mapped stock item, the stale aggregate was never re-ingested, so its inward quantity never posted. The detection view now returns 0, so no mapped-item evidence remains stranded. Ingest deletes a date's lines before re-inserting, so a later re-ingest cannot duplicate recovered lines (0 duplicate (company, guid, line_key) lines).

**Cross-FY design.** Group company = invoice company; receipt members may belong to the same or an earlier FY company (trigger `trg_inv_wrim_company_guard` enforces this); member FK to group is now by id only; each member keeps its own company, date, hash, unit and quantity; allocation uniqueness = member primary key. The 21 same-company groups are unchanged. Of the 35 candidate lines: 34 settled; 1 stays an exception (item 245, tracking 2: a later-year receipt of 25.000 shares the tracking number). Item 264 (303/31) has no receipt in any year.

## 2. Eight Podimarunnu registers (all eight files hashed; 49 register inward rows matched)
Recovered inward per comparator record (canonical before → after; Tally equal after):
| FY | Item | Tally row | Recovered Kg | Voucher numbers (where the source carried them) | Result |
|---|---|---:|---:|---|---|
| 24-25 | Artiban 1090 | 2984 | 217.520 | 1371, 700, 1539, 1679/1680, 1899, 1907, 3024, 3094, 3405, 3417 | PARITY |
| 24-25 | Balavardhini 1074 | 3015 | 12.225 | 3795 | PARITY |
| 24-25 | Pramehakalpam 1100 | 3330 | 37.221 | 1675, 1685, 1816, 2786, 3368, 3465 | PARITY |
| 25-26 | Thriphala 1111 | 3521 | 140.000 | 319, 816, 1635, 2009, 2361 | PARITY |
| 26-27 | Artiban 1090 | 3114 | 81.024 | 78, 746, 774, 1353, 1496, 1541, 1927, 2086, 2113 | PARITY |
| 26-27 | Jumbolene 1134 | 3273 | 127.200 | 443, 505, 1256, 1554, 1924, 2101 | PARITY |
| 26-27 | Regas 1212 | 3498 | 100.350 | 375, 1155, 1413 | PARITY |
| 26-27 | Thriphala 1111 | 3587 | 140.000 | 80, 353, 659, 1928 | PARITY |
Total 855.540 Kg — exactly the combined discrepancy. Lines for the same items in FYs without a register export were recovered by the same rule (provenance in the recovery table). Items 1094 (M3) and 1088 (Tribulene) were already parity.

## 3. Final figures — comparator (all three FYs, rerun after recovery)
| | Receipt 48 | Receipt 49 |
|---|---:|---:|
| Records | 4,228 | **4,228** (no population change) |
| Parity | 3,882 | **3,890** |
| Held | 335 | 335 |
| Mismatch | 10 | **2** |
| Matching negative | 1 | 1 |
FY24-25 1,337 parity / 69 hold / 1 mismatch; FY25-26 1,273 / 111 / 1; FY26-27 1,280 / 155 / 1 negative. Only the eight Podimarunnu records changed state.
**Correction:** the two remaining mismatches are item **2843 "Uluva: Grade 2"** (22.400 Kg in/out FY24-25; 21.000 FY25-26), not the Foil 29.3 Kg as stated in Receipts 46–48; the Foil line is item 1300. See register row 7.
Other checks: 118 added lines have consumption/replenishment/wastage signs 0, so consumption and rates are unchanged by construction (the scoped 3/6/12-month qualification recipe was **not** re-run; last measured 2,640/2,638/2,632 of 2,642). Fire Wood unchanged (no line of item 283 touched). 0 duplicate lines; source hashes of the eight registers recorded; 0 stale group members; group states: 261 `EXACT_SETTLEMENT`, none in review states; line states: 9,721 invoice-only, 534 exact, 1,526 relationship-review, 122 purchase-return review, 20 unallocated receipt. 8 UNCLASSIFIED lines unchanged. Cron 77 inactive.

## 4. Fresh-install and CI
- Implemented the overlay recommended in `FRESH_INSTALL_MIGRATION_DESIGN.md`: `scripts/fresh-install-overlay.mjs` derives twins of the four production-state migrations (R45, item 251, Red/White, tracked groups) in memory and writes them with every other migration, byte-identical, to a **new empty directory**. No production file or pin changed. A twin equals its original whenever `inv_movement_line` has data (so replaying it on production is harmless), skips with a NOTICE when it has none, and keeps R45's resolver guard, rules and policy on a new database. It refuses `SASV_PRODUCTION=1` or a production-looking `DATABASE_URL`, and a non-empty output directory. `scripts/fresh-install-overlay.test.mjs` is in the readiness workflow.
- **Disposable PostgreSQL 19 result (local, definitive for what was testable):** on an empty fixture schema the four originals abort (R45 "recovery/idle precondition failed", item 251 "Kg unit missing", Red/White "item identities changed", tracked groups "population changed: groups 0…"); the four twins complete, with R45 creating 2 rules, 1 policy and the resolver guard text.
- **Not achievable, definitive:** the entire 803-file chain cannot run on an empty database with or without the overlay. The very first replayed files need schemas not created anywhere in the repository (file #2 fails with `schema "lab" does not exist`); the history has no baseline snapshot. This is outside inventory scope; fixing it needs an owner-chosen baseline dump (Decision 2).
- Local tests: protected-path guard (15 pinned paths), resolver guard, spray hook, EOL guard, overlay — all pass (11/11 in this run, plus the 444 guard cases). Definitive CI on the final head: see the PR #583 checks recorded in the final summary.

## 5–7. Residual register, monitoring and formal acceptance
`RESIDUAL_EXCEPTION_REGISTER.md` and `FORMAL_ACCEPTANCE_REQUIREMENTS.md`. Monitoring: 1,343 receipts since 5 Dec, 26 non-success all recovered, 0 parser failures, no new failure since Receipt 48; strict and outcome-based positions as in Receipt 48 (windows not shortened; outcome rule not applied). Milestones remain 10/14.

## 8. Owner decisions that are indispensable
1. Accept the residual register as the governed disposition of the 335 held records and invoice/return exceptions (closes milestones 07/10), or name evidence to supply.
2. Whether to commission a baseline schema dump so a genuinely empty database can run the full chain (the overlay alone cannot).
3. Accept or reject the outcome-based monitoring rule.
4. Export the Uluva: Grade 2 Stock Item Registers (FY24-25, FY25-26) if the two remaining mismatches are to be explained.
