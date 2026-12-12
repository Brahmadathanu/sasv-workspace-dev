# Receipt 37 — Owner-confirmed voucher semantics, registry hardening and operational status (2026-12-10)

Continues [receipt 36](36_EXECUTION_RECEIPT.md). Categories are kept apart throughout: **APPLIED** (production, verified), **TESTED-UNAPPLIED**, **PROJECTED**, **BLOCKED**.

## 1. Orientation re-check
Branch `claude/inv-final-closure` = `docs/post-c1-closure-evidence`, PR #583 still draft, not merged. Head before this receipt `393df8c8` (main merged in, `integrated-pec` and `isolated` green). Production still has the receipt-35/36 migrations (`20261209140000`, `…141000`, `…142000`). Other sessions have since registered unrelated migrations (`20261210110917` … `…112507`); none touches inventory objects.

## 2. Owner decisions recorded
G1 accepted (stock-only, demand semantics unchanged). G6 population accepted in principle (not extended). Journal stock-only policy accepted. Opening-evidence payload stays local. Perfume Kg/L holds retained. The 36 owner decisions, CCF writer and PR #582 banner were not touched.

## 3. What the data says about the owner's voucher descriptions (evidence, not assumption)
| Voucher type | Lines | Evidence in canonical data | Treatment |
|---|---:|---|---|
| POS | 6,243 OUT | only 3 locations: Santhigiri Fest Stall (4,730), Flower Show stall (1,369), Exhibition – TVM (144); 1,207 vouchers; finished-goods names; no `Sales` voucher type exists in canonical data, so not a duplicate of ordinary Sales. 6,011 lines already carry `SALE_CORROBORATED` evidence in the FG disposition view | counter sale at stall/exhibition godown → class `sales_counter` |
| Production Return | 5,677 OUT, OUT_ONLY | only `Head Office Depot - IK/OK` (+2 other godowns); FG names; no receiving line in the voucher | `fg_return_disposition`; destination not evidenced, so no stock destination, no wastage, no demand |
| Material Out / Material In | 3,714 / 2,538 lines, all paired (every item pair balances exactly) | all but 14 lines (0.2 %) are finished goods moving between `Head Office Depot - IK` and fest/flower/exhibition stall godowns (narration "Fest stall", "Flower stall return", "navapoojitham stall …"). **Only 6 vouchers (14 lines: RM-SP1, RM-SP2, one tablet) go to an external facility** ("Haridev, Moovattupuzha", spray drying/powdering) | the owner's job-work description is **true for those 6 vouchers only**; the rest are internal stall distribution/returns |
| Stock Journal : Tvm / Kkd | 2,022 / 674 | depot/exhibition godowns, FG names; Tvm pairs balance 519 of 675 item-vouchers (156 are inter-item conversions with different quantities), Kkd 206 of 206 | FG transfer/conversion (paired) and adjustment (one-sided) |
| Stock Journal : RMS | 552 unclassified one-sided | RM/PM/IND items, 548 of them already in book stock by G1 | demand-neutral stock adjustment by structure |

Every one of the FG cohorts was already `ITEM_UNMAPPED` (finished goods outside RM/PM/IND) with `qty_norm_signed` null, so none ever carried a demand quantity. The 20,870 "classification review" rows of receipt 36 were therefore **bookkeeping holds, not demand holds**, and 20,368 of the 21,420 unclassified lines (95 %) were already scoped `FINISHED_GOODS` or non-stock by the evidence-governed `v_inv_movement_fg_disposition`.

## 4. Registry hardening — APPLIED (two versioned migrations, tested rollback)
`20261210100000_inv_fg_voucher_registry_dispositions.sql` (LF sha256 `cb87d944ef209f795402e974aa1b61e44e2c5ffca9aed6bcfb974d78cc711c4b`) — 18 guard rows + 10 disposition rows in `inv_movement_class_rule`, priority 72–73, voucher type primary, narration unused:
- guards: any POS / Production Return / Stock Journal Tvm / Kkd / Material In / Material Out line whose item is **mapped to RM, PM or IND stays UNCLASSIFIED** (never silently admitted);
- `sales_counter` (POS OUT), `fg_return_disposition` (Production Return OUT), `material_conversion` (Tvm/Kkd BOTH), `adjustment_positive/negative` (Tvm/Kkd one-sided), `transfer_godown` (Material In/Out BOTH);
- all signs 0 and `in_stock_equation=false` (the first draft used true, which mislabelled 15,185 lines `UOM_REVIEW` in the posting view; caught on read-back and corrected atomically), and **no new class is evidence-only** (an evidence-only class such as `transfer_internal` would divert future Material In/Out lines out of `inv_movement_line` at ingest and break the FG evidence view);
- rule 47 (owner-approved spray custody, priority 71) still wins for the 14 custody lines.

`20261210101000_inv_rms_one_sided_structural_adjustments.sql` (sha256 `8db9d200e458b57eb05e1808005df8949c66862782e59efffe79644247037235`) — 6 rules, priority 43: `Stock Journal : RMS` IN_ONLY/OUT_ONLY for RM/PM/IND → `adjustment_positive/negative`, signs 0, `in_stock_equation=true`. Applies only to the 548 previously UNCLASSIFIED lines; the 2 unmapped lines stay held.

Verification (production):
- unclassified lines 21,420 → **8** (6 single-sided Material Out, including one 29.3 Kg printed-foil line, and 2 unmapped RMS);
- line hashes identical, demand checksum identical (−205,608,315.709), `in_stock_equation` quantity identical;
- posting view: every status unchanged except `STOCK_POSTED_CONSUMPTION_HOLD` 550 lines / 114,062.128 → `CLASSIFIED` (same quantity, now carried by the stock equation); total posted quantity unchanged;
- integrity exceptions 0 (a transient `OVERDUE_PROJECTION_PUBLICATION` appeared after each reclassification and cleared on the 5-minute projection refresh, so the monitoring path works).

Narration-dependent rules (receipt 36 mislabelled rule 9; the real set is 12, 13, 41, 44, 45, 47, 49, 50): **kept**. Only 44 and 45 carry a consumption sign (4 lines, 4,141 units); each cites an original issue and, independently, **matches an existing issue voucher with identical item and quantity** (PM-Issue 146 of 11 May 2026 for the three filling-cancel lines; RM-Issue 229 of 11 May 2024 for the Thalakam Sudhi line), so the consumption they carry is corroborated by structure and unchanged. 12/13/41/49/50 are demand-neutral (signs 0); structural rule 43 now covers the same population without narration.

Rollback (tested in production inside a rolled-back block): `prepared/RECEIPT_37_ROLLBACK.sql` restores the line-level state **exactly** (signature `c4d0f071d5dbecdc03b826029a5e00ed` before = after rollback; 42 rules → 70 → 42; 21,420 unclassified restored).

## 5. Job-work custody
Reused the existing custody class (`transfer_custody`, rule 47) for the 6 external vouchers; stock stays enterprise-owned, no consumption, no sale, no purchase. Returned/consumed/lost quantities cannot be linked structurally (the receiving leg would be a different voucher with no reference) and were not inferred; no processed-output receipt exists as Material In (all 2,538 Material In lines are internal stall returns). Open for the owner: if spray-processed output returns under another voucher type, name it. A separate job-work module is **not** proposed; the future need is a voucher-reference link between dispatch and receipt.

## 6. Worker deployment — BLOCKED (host offline), cause now understood
Share and port 445 unreachable. Receipts show the worker runs a **daily window ≈04:45–10:30 IST** (7–10 Dec, 46–54 receipts a day) and was active on 10 Dec until 10:00 IST; it is outside its window now, still `inv-movement-v1.1`. Nothing could be staged. Exact owner instruction (unchanged, still correct for the package):
```powershell
cd C:\tally-agent\operator_stage_20261209b
.\ASUS_PN41_PARSER_DEPLOY.ps1 -Stage C:\tally-agent\operator_stage_20261209b
```
Copy `D:\claude-sessions\operator_stage_20261209b` to that path first (while the host is awake). Not run by me; no execution-policy change; v1.1 backups and rollback preserved.

## 7. Fire Wood recovery — NOT RUN (depends on §6); pilot acceptance tests unchanged from receipt 36 §8
**190 Kg outward Journal (voucher 246, 6 Apr 2024) — source review done.** Register rows: voucher 246 carries **inward 19,610 Kg (₹101,972) and outward 190 Kg (₹988) in the same voucher**, both ₹5.20/Kg, for the same ledger (Ex-Serviceman Rubbers) as voucher 245 (4 Apr, 19,610 Kg). Closing arithmetic 107,175 + 19,610 − 190 = 126,595 matches the register. It is a **paired in-voucher correction, not a lone outward**; the existing `JOURNAL_LEDGER_STOCK_OUT` policy (shape BOTH) admits it with its inward. No special disposition was created. The expected FY24-25 closing of 204,724 Kg depends on this −190 and is checked at pilot time.

## 8. Systemic Journal exposure
Plain Journals are absent from `inv_movement_line` for every item, so exposure beyond Fire Wood is **unknown, not zero**. Proportionate method (no blanket re-extraction): enqueue only the 33 Fire Wood dates first; the structure record (`record_inv_movement_structure`, integrity rules 7–8) then reports inventory-bearing Journals on those days for any item; widen only to dates where other items appear. Real-worker proof of the structure mechanism is pending §6.

## 9. Actual stock parity (same cutoffs, workbooks and opening evidence; unchanged by this receipt because posted quantities are identical)
FY24-25: 1,331 parity / 69 held / 6 mismatch of 1,406. FY25-26: 891 / 111 / 381 of 1,383. FY26-27: 1,273 / 155 / 5 mismatch / 1 negative of 1,434. **Total 3,495 / 335 / 392 / 1 of 4,223** (mutually exclusive, one denominator).

Corrections to receipt 36: Fire Wood is **three** mismatch records (one per FY: Stock Summary rows 797, 822, 844), not "a negative plus three"; the single negative-book record is **Anchanakkallu** (FY26-27; Tally's own closing is −0.455 and canonical agrees on inward, outward and closing), which the replay will not change and which is a Tally-side negative book, not a fault. After the replay the three Fire Wood records are projected to reach parity: **projected 3,498 parity / 335 held / 389 mismatch / 1 negative of 4,223** (not yet achieved).

## 10. FY25-26 concentration (381 of 392) — characterised, root cause **not** established
Without holds, FY25-26 has 224 outward-only (canonical outward below Tally), 153 inward-only, 3 both and 1 inward-excess. FY24-25 has 6 and FY26-27 has 5. Typical gap is tiny (median 0.7), mostly "(D)" dried-herb items. Eliminated: parser version (every FY loaded by one v1.1 run, same as FY24-25); dropped lines (parsed = stored + evidence-only on every one of 983 days); stale ingestion (ingested 5–6 Dec); alternate-unit rounding (2 lines differ by ≤0.002); any single voucher-cohort sum (1 of 224 exact matches); evidence-only diversion (explains 3 items, e.g. a Stock Journal : Prdn 21/21 pair for Uluva Grade 2). Strong association: 88–90 % of the mismatching items have production RM-Issue lines against 26 % of parity items. **Indispensable input**: Tally Stock Item Registers for 3 sample items (e.g. Aadutheendappala (D), Aanachuvadi (D), Uluva: Grade 2) for FY25-26, exactly like the Fire Wood registers. Nothing was balanced or extrapolated.

## 11. Consumption-rate integrity (anchor Nov 2026, 2,642 RM/PM/IND items, live scoped view; "before" = registry changes rolled back inside a rolled-back block)
| Window | Qualified before | **Qualified now** | Classification-incomplete before → now | Unresolved identities |
|---|---:|---:|---:|---:|
| 3 months | 2,564 | **2,640** | 78 → 2 | 0 |
| 6 months (authoritative) | 2,547 | **2,638** | 94 → 3 | 0 |
| 12 months | 2,499 | **2,632** | 142 → 9 | 0 |

Qualified = VALID or VERIFIED_ZERO. Remaining: 1 UOM-incomplete item (perfume Kg/L hold, no factor invented), the 6 single-sided Material Out lines and 2 unmapped RMS lines. **Fire Wood unchanged**: May 2026 0 (VERIFIED_ZERO), June 2026 105,000, 3/6/12-month averages 38,483.33 / 48,525.00 / 36,871.08. No consumption, replenishment or wastage quantity changed anywhere (checksum identical). No planner cutover, no C2 publication.

## 12. MOS / planner readiness
Canonical stock readiness is **not** declared: parity 3,495 of 4,223 (82.8 %), 392 mismatches and the Journal replay are open. MOS-ceiling and direct-procurement figures of receipt 27 are not re-derived (they depend on stock parity). Remaining planner blockers: worker parser v1.2, Fire Wood replay, FY25-26 mismatch cause, Approval D.

## 13. Monitoring (honest account, not shortened)
Receipts: 5 Dec 68 (from 22:29 IST), 6 Dec 983, 7 Dec 46, 8 Dec 54, 9 Dec 47, 10 Dec 49 (to 10:00 IST). Daily probe (job 71) succeeded 3/3; daily redo (job 72) succeeded 2 and **failed once on 8 Dec 00:15 UTC ("No recent successful inventory probe")**, recovering on the next run; retrospective (74) 6/6; recovery and integrity capture (75) 34/34; projection refresh (76) 641/641. The seven-day interval is **not** complete (about five days, one interruption) and is not shortened; installing the two-file parser adds a **separate 3-day focused acceptance** of the structure mechanism (decision for you).

## 14. Repository
New: two migrations, `prepared/RECEIPT_37_ROLLBACK.sql`, guard pins for both (guard test now pins 5), this receipt, tracker line. The seven CRLF-differing migrations were not normalised or staged. Nothing from `D:\tally-reports`, no XML, no credentials.

## 15. Rollback evidence
Registry: §4 (exact). G6 / G4 / G1 / G2: receipt 36 §18 and `RECEIPT_36_ROLLBACK.sql`. Parser: `-Rollback`.

## 16. Formal milestones: **10/14 accepted — unchanged** (original definitions restored)
Open: **07** residual mapping/UOM/classification/semantics (now 8 unclassified lines, 3 perfume UOM holds, 8 opening-evidence rows local), **10** stock reconciliation (3,495 of 4,223), **13** operational closure and monitoring, **14** Approval D and legacy retirement. Technical gates (G1, G4, G6, registry) are tracked separately and close no milestone by themselves.

## 17. Genuinely indispensable owner actions
1. Run the §6 deploy on ASUS-PN41 inside its 04:45–10:30 IST window, then tell me.
2. Export 3 Stock Item Registers for FY25-26 (§10).
3. Decide the extra 3-day acceptance after the parser install (§13).
4. Name the voucher type under which spray-processed material returns (§5), or confirm none exists.
5. Authorise a write path for the 8 opening-evidence rows, or keep them local.
