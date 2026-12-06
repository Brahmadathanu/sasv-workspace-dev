# 06 — Current-year (SASV 2026-2027) extraction and reconciliation evidence (Package C3)

Status: **partial — parser, classification contract and reconciliation logic validated on real retained data; the corrected facts have NOT been written to production and the full-FY run has NOT been executed** (requires gates 1–2). Tally is unreachable from the dev machine, so no live Tally report cross-check was possible.

## A. Known case — Fire Wood, 2026-04-01 (real XML + live DB snapshots)
| Check | Result |
|---|---|
| `Firewood - Issue` vouchers | **8** (nos. 1–8) |
| Outward Fire Wood (Kg) | 750+750+700+700+500+700+700+800 = **5,600** (parser output; unit test asserts it) |
| Separate adjustment | `Stock Journal : RMS` "Excess stock" **+5,587 Kg** (inward, rate ₹5.20) |
| Classification (live DB rules, fixture) | 8 lines `consumption_fuel`, sign +1 → April consumed **5,600**; adjustment `adjustment_positive`, sign 0 → **5,587 reported as excluded**, not consumption |
| **Stock equation vs live daily snapshot** | closing 2026-03-31 = **13.0 Kg** (`tally_fuel_stock_snapshot`); 13 + 5,587 − 5,600 = **0.0** = closing 2026-04-01 (**0.0**). **Residual = 0** — and without the adjustment the stock would be −5,587, confirming it is a genuine inward correction, not consumption |
| **Varali** | issue lines 105 + 65 = **170 Kg**; snapshot 2026-03-31 21,080.27 → 2026-04-01 20,910.27 = **−170.00**. **Residual = 0** |

## B. RM/PM parity — canonical rules vs existing `tally_rm_pm_issues_snapshot` (4 real days, per UOM)
| Day | RM/PM × UOM groups | Result |
|---|---|---|
| 2026-04-01 | PM Nos 2,274; RM Kg 1,157.085 (168 lines); RM Gm 1; RM Nos 200 | **exact match** (counts and quantities) |
| 2026-06-01 | PM Kg 19.685, PM Nos 17,627, RM Kg 750.265, RM Ltr 35 | **exact match** |
| 2026-06-05 | PM Kg 6, PM Nos 13,909, RM Kg 1,223.670, RM Ltr 108 | **exact match** |
| 2026-08-06 | see below | **explained differences** |

2026-08-06: legacy parser run on the retained XML and canonical rules differ in exactly 4 lines, all **legacy defects**:
1. `Manjal Podi - Production` 10 + 12.66 Kg — `RM - Issue` / Stock Journal **IN** lines (issue returns) counted by legacy as consumption (+22.66 Kg); canonical `issue_return` = −22.66.
2. `RM -Thriphaladi Enna` 60 Kg — manufacturing-journal parent stub with a name typo (`RM -` not `RM - `), counted by legacy as a consumed material; canonical stub rule keys on mode+direction, excluded.
3. `RM - Tribulene Podimarunnu` 11.95 Kg — a genuine material whose name starts with `RM - `, **dropped** by legacy's name-prefix parent heuristic; canonical includes it.

Additionally the **DB snapshot for 08-06 (RM Kg 124 lines / 2,381.686; Ltr 5 / 206) is larger than the legacy parse of the retained XML (122 / 2,332.186; 3 / 68)**: 2 Kg lines (49.5 Kg) and 2 Ltr lines (138 Ltr) exist in the DB but not in the XML fetched 2026-08-07 09:58 ⇒ vouchers posted/changed after that fetch (late posting). Not attributable to the parser. Consequence: trailing days must be re-extracted daily (doc 09).

Net effect on existing consumption history if/when switched: legacy over-/under-statements as above (small, but non-zero); to be quantified per FY by `v_inv_rm_pm_issue_parity` after backfill.

## C. Sample coverage achieved vs requested
| Requested | Covered? |
|---|---|
| Fire Wood, Varali | ✔ A |
| Other fuel (Umi, Briquette, LPG) | ✘ no movements in sample days |
| Representative IND consumables | ◐ adhesive tapes via `PM - Issue` (stock journal); no `Receipt/Purchase` of IND on sample days |
| RM, PM | ✔ B |
| Purchase returns, transfers (RM/PM/IND), RM/PM adjustments | ✘ not present in sample (FG transfers and Fire Wood adjustment only) — rules unverified on real data |
| Months | ◐ 6 retained days (Apr, May, Jun×2, Aug×2); 8 further days fetched on the Tally PC but not readable from here (doc 02) |

## D. Full FY 2026-27 recovery (prepared, not run)
`enqueue_inv_movement_range('SASV 2026-2027','2026-04-01','<yesterday>', '<run>')`, dry-run first, in staged batches (doc 07/09). After the pilot, completion = `inv_movement_missing_days` empty; reconcile with `v_inv_movement_reconciliation` (residual explained or listed) and `v_inv_rm_pm_issue_parity`.
