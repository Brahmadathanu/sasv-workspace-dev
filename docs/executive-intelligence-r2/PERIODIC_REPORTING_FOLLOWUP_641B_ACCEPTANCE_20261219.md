# Periodic Reporting — issue 641 follow-up (WP-01 to WP-04): production acceptance receipt, 19 Dec 2026

Server PR 646 (merged, `53338fbd`) and the client PR that carries this document. No Electron release. No new costing system, no new report snapshot, no change to the bank gate, approvals, cron jobs 36, 37, 38, 39, 44, 80, 81, 82, schedules, role timeouts or source data. No production data was written; the only production changes are the two additive migrations below.

## Server (live)
| Item | Result |
|---|---|
| Migrations | `ei_periodic_reporting_valuation_641b`, `ei_periodic_reporting_valuation_641b_priority_single_pass` (pre-definitions kept as `_pre641b` in `material_readiness_rollback_defs`; rollback body `prepared/valuation-641b-rollback-body.sql`) |
| Guards | `bank_rate_candidates` md5 unchanged (`87e40aab…`); 8 cron jobs active, definition hash unchanged; new functions not executable by anon, authenticated or service_role |
| Before deployment | Full migration run in a forced-rollback transaction on production; PG16 chain with signed HTTP (seven stage combinations, denials) and rollback restoration; PG16 and PG17 CI green |
| Timing (authenticated, production) | Statement 0.2 to 1.8 s; Daily 12.3 s, Weekly 13.1 s, Monthly 21.6 s |
| Seven stage combinations, November 2026 | Six return documents; WIP-only is refused 55000 "Approved reconciled close required", as before |

### WP-01 — November statement (costing run 158, draft)
61 lines before: 18 valued, 43 unvalued. Now classified, each line with a specific reason:
- Established 18 (17 bulk, 1 bottled) — exactly the bank-gate rates and exact decimals as before.
- Provisional 29 (24 bulk, 5 bottled) — the run's complete cost; the only open point is resolved stale-purchase, stock-fallback or manual rate warnings (line level validated). Value shown separately, never in `value_exact`, never in a bank total.
- Unavailable 14 — 4 historical balance discrepancies, 3 bulk internal-source review, 1 bulk missing material rate, 3 bulk cost components incomplete (materials-stores allocation not ready), 1 bulk with no costing snapshot, 2 bottled internal-source review.
- 9 negative bottled keys stay excluded; each is now diagnosed (transfer without packing event, or transfer exceeding recorded packing). WIP stays a standard-cost estimate outside every total.
- Totals: established 1,007,080.27; provisional 1,355,293.38 (separate); combined total withheld because 14 lines are unavailable and 9 keys are excluded.
- The 4 balance discrepancies are late entries (packing and transfer rows created 2 Dec for 30 Nov / 1 Dec business dates). No adjustment was made; neither balance is chosen.

### WP-02 — material readiness
The 117 stock-record exceptions reconcile exactly to 8 raw materials with a negative recorded balance and about 18 stock-required materials with no stock record (mostly "Sudhi" or processed items). New `rm_material_priority` ranks raw materials per batch population from the same book evidence and withholds itself unless it reconciles to the 117 (it does). Packing-material priority stays "not established": no per-item packing requirement source exists.

### WP-03 — sales and inventory data quality
Unmapped raw sales for 1 Nov to 18 Dec: 315 rows, ₹4,27,161.92 (1.88% of raw value), all `SKU_ALIAS_MISSING`, 14 traded or non-manufactured items. This is not a calculation defect. The consumables stock source has had no import since 12 Dec (latest as-of 2026-12-12 against 2026-12-19 for the other sources); nothing in the database ingests it.

## Owner decisions that cannot be made from evidence
1. Master data: whether the ~18 "Sudhi"/processed items should hold stock, be in-house, or be semi-process (`rm_procurement_mode`).
2. Stock entries or corrections for the 8 materials with a negative recorded balance (Cheru Vazhuthina Veru (D) is the largest).
3. SKU aliases or master records for the 14 traded items, or a decision that they are out of the sales report.
4. Restart the consumables import (upstream ETL).
5. Costing Suite: Sudarsanam Gulika has no material rate; internal-source review for Balasarvangam Mukkoottu, Balasarvangam Soft Gel Capsule, Chathilinga Thailam (and its soft gel capsule) and Manasamithra Vatakam; materials-stores allocation for Murivenna, Vetpalai Thailam, Bala Thailam and Balasarvangam Mukkoottu; no snapshot for Thanurakshini Capsule.
6. Late-entered packing and transfer records behind the 4 discrepancies and the 9 negative keys.

## Client (this PR)
Done: the statement on screen, PDF and CSV shows established, provisional and unavailable lines separately with separate subtotals and an explicit incomplete-total note (CSV keeps every earlier column and appends class, reason and exact provisional value); raw unmapped sales financial significance and monthly raw/mapped summary; territory tables rank assigned territories only and the duplicated territory share chart is gone; RM priorities with stock-record exceptions in the production summary; two technical disclaimers removed. Cache token `20261219-pr17`.
Not done in this package: compact plan-performance layout, PDF pagination refinements, stage-colour unification, annexure classification changes and the reporting-date wording. They need design review against the live documents and are carried forward.

## Final mobile checklist (iPhone PWA)
1. Open Periodic Reporting, reload once so the new version loads.
2. Manufacturing Inventory Statement, November 2026, Finished bulk + Bottled stock: lines marked "prov." are separate; an "Unavailable" reason shows on each missing line; a valuation line reads "18 established, 29 provisional, 14 unavailable"; no statement total is shown.
3. Download the PDF and CSV: values agree with the screen; CSV has three new trailing columns.
4. Weekly report: Territory table lists assigned territories only; the unassigned amount is stated in words.
5. Materials: raw-material priorities appear, with stock-record exceptions named.
6. Sales data coverage shows the unmapped raw rows and their value.
Workflow closure stays open until the owner confirms the PWA on the phone.
